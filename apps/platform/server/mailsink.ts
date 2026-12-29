/*
 * A mail catcher for projects run on this machine (D109): a minimal SMTP server on 127.0.0.1 that
 * accepts every message and keeps it in memory, so a project run locally can send its sign-in codes
 * without a real mail server and the platform can show them. It never relays anything anywhere.
 */
import net from 'node:net';

export type CaughtMail = { at: string; to: string; subject: string; text: string; code: string | null };

/** Header value, unfolded. */
const header = (head: string, name: string) =>
  new RegExp(`^${name}:\\s*(.*(?:\\r?\\n[ \\t].*)*)`, 'im')
    .exec(head)?.[1]
    ?.replace(/\r?\n[ \t]+/g, ' ')
    .trim() ?? '';

/** RFC 2047 encoded words (=?utf-8?B?…?= / =?utf-8?Q?…?=) in a header. */
const words = (s: string) =>
  s.replace(/=\?[^?]+\?([bq])\?([^?]*)\?=/gi, (_m, enc: string, text: string) =>
    enc.toLowerCase() === 'b'
      ? Buffer.from(text, 'base64').toString('utf8')
      : Buffer.from(
          text.replace(/_/g, ' ').replace(/=([0-9a-f]{2})/gi, (_x, h: string) => String.fromCharCode(parseInt(h, 16))),
          'latin1',
        ).toString('utf8'),
  );

const quotedPrintable = (s: string) =>
  Buffer.from(
    s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_m, h: string) => String.fromCharCode(parseInt(h, 16))),
    'latin1',
  ).toString('utf8');

/** The readable text of a message: its parts decoded (base64, quoted-printable), HTML tags dropped. */
export function readMail(raw: string): Omit<CaughtMail, 'at'> {
  const split = raw.search(/\r?\n\r?\n/);
  const head = split < 0 ? raw : raw.slice(0, split);
  const body = split < 0 ? '' : raw.slice(split).replace(/^\r?\n\r?\n/, '');
  const decode = (partHead: string, partBody: string) => {
    const enc = header(partHead, 'Content-Transfer-Encoding').toLowerCase();
    if (enc === 'base64') return Buffer.from(partBody.replace(/\s+/g, ''), 'base64').toString('utf8');
    if (enc === 'quoted-printable') return quotedPrintable(partBody);
    return partBody;
  };
  const texts: string[] = [];
  const walk = (h: string, b: string) => {
    const boundary = /boundary="?([^";\r\n]+)"?/i.exec(header(h, 'Content-Type'))?.[1];
    if (!boundary) return void texts.push(decode(h, b));
    for (const part of b.split(`--${boundary}`).slice(1)) {
      if (part.startsWith('--')) break;
      const at = part.search(/\r?\n\r?\n/);
      if (at < 0) continue;
      walk(part.slice(0, at), part.slice(at).replace(/^\r?\n\r?\n/, ''));
    }
  };
  walk(head, body);
  const text = texts
    .join('\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    to: words(header(head, 'To')),
    subject: words(header(head, 'Subject')),
    text: text.slice(0, 2000),
    code: /\b(\d{6})\b/.exec(text)?.[1] ?? null,
  };
}

export async function startMailSink(onMail: (mail: CaughtMail) => void): Promise<{ port: number; close(): void }> {
  const server = net.createServer((socket) => {
    socket.setEncoding('utf8');
    let buffer = '';
    let data: string | null = null;
    const say = (line: string) => socket.write(`${line}\r\n`);
    say('220 craeftware-local ESMTP');
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      for (;;) {
        if (data !== null) {
          const end = buffer.indexOf('\r\n.\r\n');
          if (end < 0) return;
          data += buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          const raw = data.replace(/^\.\./gm, '.');
          data = null;
          try {
            onMail({ at: new Date().toISOString(), ...readMail(raw) });
          } catch {
            /* an unreadable message is still accepted */
          }
          say('250 OK: kept');
          continue;
        }
        const nl = buffer.indexOf('\r\n');
        if (nl < 0) return;
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        const verb = line.slice(0, 4).toUpperCase();
        if (verb === 'EHLO' || verb === 'HELO') {
          socket.write('250-craeftware-local\r\n250 8BITMIME\r\n');
        } else if (verb === 'DATA') {
          data = '';
          say('354 End data with <CR><LF>.<CR><LF>');
        } else if (verb === 'QUIT') {
          say('221 Bye');
          socket.end();
          return;
        } else say('250 OK');
      }
    });
    socket.on('error', () => socket.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { port: (server.address() as net.AddressInfo).port, close: () => server.close() };
}
