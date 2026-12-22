import fs from 'node:fs';
import path from 'node:path';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { AdminSchema } from '@/api/schema';
import { messages, type MessageKey } from '@/i18n/messages';
import { renderAt, Route } from '@/test/render';
import { Sentence, whereOf, type Log } from './activity';
import { roleSaid } from './roles';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const files = (dir: string): string[] =>
  fs.readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf8' }).map((f) => path.join(ROOT, dir, f));
/** Every code the engine and the Spring Boot core write in the log. */
const written = () => {
  const code = [...files('packages/api/src'), ...files('packages/cli/templates/core-spring')]
    .filter((f) => /\.(ts|java)$/.test(f))
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('\n');
  const found = [
    ...code.matchAll(/['"]((?:auth|page|cpage|entry|settings|media|submission|privacy|user|role|hook)\.[a-z_.]+)['"]/g),
  ].map((m) => m[1]!);
  return [...new Set(found)].filter((a) => code.includes(a) && !/^hook\.(?!refuse)/.test(a));
};

const log = (o: Partial<Log>): Log => ({
  id: 1,
  created_at: '2026-12-20T10:00:00Z',
  user_email: 'sara@example.test',
  user_name: 'Sara',
  action: 'page.publish',
  section: 'pages',
  target_id: 'home',
  target_label: 'Accueil',
  details: {},
  ...o,
});
const said = (l: Log, schema?: AdminSchema) => {
  renderAt('/', <Route path="/" element={<p data-testid="s"><Sentence log={l} schema={schema} /></p>} />); // prettier-ignore
  const text = screen.getByTestId('s').textContent;
  const href = screen.queryByRole('link')?.getAttribute('href') ?? null;
  cleanup();
  return [text, href];
};
afterEach(cleanup);

describe('the activity log in sentences', () => {
  it('has a sentence for every action written', () => {
    const codes = written();
    expect(codes.length).toBeGreaterThan(40);
    const missing = codes.filter((a) => !(`did_${a.replace(/^cpage\./, 'page.').replaceAll('.', '_')}` in messages));
    // hooks' names, which are not actions
    expect(missing.filter((a) => !/^(page|entry|settings|submission)\.(before|after)/.test(a))).toEqual([]);
  });

  it('names our own roles in the reader’s language, and the client’s as they wrote them', () => {
    const t = (k: MessageKey) => (messages[k] as Record<string, string>).ar!;
    expect(roleSaid('Éditeur', t)).toBe('محرر');
    expect(roleSaid('Chef de salle', t)).toBe('Chef de salle');
  });

  it('names the site’s pages in the reader’s language, not as the log was written', () => {
    const schema = { pages: [{ slug: 'home', label: { fr: 'La une' } }], settings: [], forms: [], collections: [] };
    expect(said(log({}), schema as unknown as AdminSchema)[0]).toBe('Sara a publié la page La une');
  });

  it('says who did what, and leads to it', () => {
    expect(said(log({}))).toEqual(['Sara a publié la page Accueil', '/pages/home']);
    expect(
      said(
        log({
          action: 'entry.update',
          section: 'collection:news',
          target_id: '4',
          target_label: 'Portes',
          details: { collection: 'Actualités' },
        }),
      ),
    ).toEqual(['Sara a modifié Portes dans Actualités', '/collections/news/4']);
    expect(said(log({ action: 'cpage.delete', target_id: '7', target_label: 'Offre' }))).toEqual([
      'Sara a mis la page Offre à la corbeille',
      '/bin',
    ]);
    expect(
      said(log({ action: 'submission.status', section: 'submissions', target_id: '3', target_label: 'Omar', details: { to: 'done' } })), // prettier-ignore
    ).toEqual(['Sara a changé l’état de la demande de Omar : Traité', '/submissions?open=3']);
    expect(
      said(log({ action: 'media.upload', target_label: '2 files', details: { files: ['a.png', 'b.png'] } })),
    ).toEqual(['Sara a ajouté 2 fichiers à la médiathèque', '/media']);
  });

  it('keeps a name that looks like a placeholder or like markup as it is', () => {
    expect(said(log({ user_name: '<b>{what}</b>', target_label: '{who}' }))[0]).toBe(
      '<b>{what}</b> a publié la page {who}',
    );
  });

  it('says an action it does not know, from a project’s own code', () => {
    expect(said(log({ action: 'orders.ship', section: 'orders', target_id: '9', target_label: 'N° 9' }))).toEqual([
      'Sara : orders.ship N° 9',
      null,
    ]);
    expect(whereOf(log({ action: 'auth.login', target_id: null }))).toBeNull();
  });
});
