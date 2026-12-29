/* The browser tools given to the AIs (D116, D153): a picture comes back as one, and their definitions, sent
 * with every request, stay small. */
import { spawn } from 'node:child_process';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const asked: any[] = [];
const platform = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  asked.push(JSON.parse(body));
  const { action } = asked.at(-1);
  res.setHeader('content-type', 'application/json');
  res.end(
    JSON.stringify(
      action === 'screenshot'
        ? { ok: true, data: { image: 'data:image/jpeg;base64,QUJD' } }
        : { ok: true, data: 'Done.' },
    ),
  );
});
let ask: (method: string, params?: object) => Promise<any>;
let stop = () => {};
beforeAll(async () => {
  await new Promise<void>((r) => platform.listen(0, '127.0.0.1', () => r()));
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'browser-mcp.ts');
  const child = spawn(process.execPath, ['--experimental-transform-types', '--no-warnings', script], {
    env: { ...process.env, FK_URL: `http://127.0.0.1:${(platform.address() as AddressInfo).port}`, FK_PROJECT: 'p' },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  stop = () => void child.kill();
  const waiting = new Map<number, (r: any) => void>();
  readline.createInterface({ input: child.stdout }).on('line', (l) => {
    const m = JSON.parse(l);
    waiting.get(m.id)?.(m.result);
  });
  let n = 0;
  ask = (method, params) =>
    new Promise((r) => {
      waiting.set(++n, r);
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`);
    });
});
afterAll(() => {
  stop();
  platform.close();
});

describe('the browser tools', () => {
  it('give a screenshot as an image, and the rest as text', async () => {
    const shot = await ask('tools/call', { name: 'browser_screenshot', arguments: {} });
    expect(shot).toEqual({ content: [{ type: 'image', data: 'QUJD', mimeType: 'image/jpeg' }] });
    const view = await ask('tools/call', { name: 'browser_view', arguments: { width: 'phone', dark: true } });
    expect(view.content).toEqual([{ type: 'text', text: 'Done.' }]);
    expect(asked.at(-1)).toMatchObject({ action: 'view', args: { width: 'phone', dark: true } });
  });

  it('stay small: under 3,900 characters for all of them (3,400 before the two of D211 and D214)', async () => {
    const { tools } = await ask('tools/list');
    expect(tools).toHaveLength(18);
    expect(JSON.stringify(tools).length).toBeLessThan(3900);
  });
});
