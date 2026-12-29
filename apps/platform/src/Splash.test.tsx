/* The desktop app's splash (desktop/splash/index.html), which also says when its server stopped (D205). */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

const html = fs.readFileSync(path.join(import.meta.dirname, '../../../desktop/splash/index.html'), 'utf8');
const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!;
const body = /<body>([\s\S]*?)<script>/.exec(html)![1]!;

const invoke = vi.fn(async (_command: string) => {});
function open(search: Record<string, string> = {}, languages = ['en-GB']) {
  document.body.innerHTML = body;
  const run = new Function('location', 'navigator', 'window', `${script}; return WORDS;`);
  return run(
    { search: `?${new URLSearchParams(search)}` },
    { languages },
    { __TAURI_INTERNALS__: { invoke } },
  ) as Record<string, Record<string, string>>;
}
const el = (id: string) => document.getElementById(id)! as HTMLButtonElement;
afterEach(() => {
  invoke.mockReset().mockResolvedValue(undefined);
  document.body.innerHTML = '';
});

it('shows the mark and the name while the server starts, and nothing to press', () => {
  open();
  expect(el('report').hidden).toBe(true);
  expect(el('name').hidden).toBe(false);
  expect(el('name').getAttribute('aria-label')).toBe('Cræftware');
  // drawn, a shape for each letter: no font is in the app (D215)
  expect(el('name').querySelectorAll('path')).toHaveLength(9);
  expect(el('mark').getAttribute('aria-label')).toBe('Cræftware is starting');
});

it.each([
  ['stopped', 'Cræftware stopped', 'Your projects and conversations are kept. What was running is stopped.'],
  ['failed', 'Cræftware could not start', ''],
])('says that the server %s, with its last lines as plain text', (state, title, text) => {
  open({ state, said: 'Error: <b>é</b>\nexit code 1' });
  expect(el('report').hidden).toBe(false);
  expect(el('name').hidden).toBe(true);
  expect(el('title').textContent).toBe(title);
  expect(el('text').textContent).toBe(text);
  expect(el('said').textContent).toBe('Error: <b>é</b>\nexit code 1');
  expect(el('said').querySelector('b')).toBeNull();
  expect(document.activeElement).toBe(el('restart'));
  el('log').click();
  expect(invoke.mock.calls).toEqual([['show_log']]);
});

it('restarts once however often it is pressed, and again only if that was refused', async () => {
  open({ state: 'stopped' });
  expect(el('said').hidden).toBe(true);
  el('restart').click();
  el('restart').click();
  expect(invoke.mock.calls).toEqual([['restart_server']]);

  invoke.mockReset().mockRejectedValue(new Error('refused'));
  open({ state: 'stopped' });
  el('restart').click();
  await vi.waitFor(() => expect(el('restart').disabled).toBe(false));
});

it('speaks the first language of the system it knows, else French', () => {
  const words = open({ state: 'stopped' }, ['de-DE', 'ar-MA', 'en']);
  expect(document.documentElement.dir).toBe('rtl');
  expect(document.documentElement.lang).toBe('ar');
  expect(el('restart').textContent).toBe(words.ar!.restart);
  open({ state: 'stopped' }, ['de-DE']);
  expect(document.documentElement.dir).toBe('ltr');
  expect(el('restart').textContent).toBe('Redémarrer');
  const keys = Object.keys(words.fr!);
  for (const lang of ['en', 'ar']) expect(Object.keys(words[lang]!)).toEqual(keys);
  expect(Object.values(words).every((w) => Object.values(w).every(Boolean))).toBe(true);
});
