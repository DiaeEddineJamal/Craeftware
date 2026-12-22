/* Searching past conversations (D155). */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createConversations } from './conversations.js';
import { around, createSearch } from './search.js';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-search-'));
afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

describe('the part shown', () => {
  it('ignores case and accents, and shows the words as written', () => {
    expect(around('La Tour Éiffel, le soir', 'eiffel')).toEqual({
      before: 'La Tour ',
      match: 'Éiffel',
      after: ', le soir',
    });
    expect(around('اللَّون الأزرق', 'اللون')?.match).toBe('اللَّون');
  });
  it('wants every word, the phrase first', () => {
    expect(around('blue walls and a blue door', 'blue door')).toMatchObject({ match: 'blue door' });
    expect(around('a door, painted blue', 'blue door')).toMatchObject({ match: 'blue' });
    expect(around('a blue wall', 'blue door')).toBeNull();
    expect(around(`${'x'.repeat(200)} here`, 'here')!.before).toHaveLength(61);
  });
});

it('finds requests and replies in the projects asked, newest first, and sees what was just written', () => {
  const conversations = createConversations(home);
  const search = createSearch(home);
  const say = (project: string, prompt: string, reply: string) => {
    const c = conversations.create(project);
    const t = conversations.begin(project, c.id, { cli: 'claude', prompt, web: false });
    conversations.update(project, c.id, (x) => void (x.turns[0]!.said = [reply]));
    return { c: c.id, t: t.id };
  };
  const one = say('p1', 'Paint it indigo', 'Done.');
  say('p2', 'indigo too', '');
  expect(search(['p1'], 'INDIGO')).toEqual([
    expect.objectContaining({ project: 'p1', conversation: one.c, turn: one.t, from: 'person', match: 'indigo' }),
  ]);
  conversations.update('p1', one.c, (x) => void x.turns[0]!.said.push('The indigo is on the wall now.'));
  expect(search(['p1'], 'indigo').map((h) => h.from)).toEqual(['ai', 'person']);
  expect(search(['p1', 'p2'], 'indigo')).toHaveLength(3);
  expect(search(['p1'], 'i')).toEqual([]);
});
