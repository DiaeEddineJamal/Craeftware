/* When a watched pull request is fixed, merged, or given back to the person (D191). */
import { describe, expect, it } from 'vitest';
import type { Follow } from './pull-follow.js';
import { next, type FixWatch, type LandWatch } from './pull-watch.js';

const fix: FixWatch = { id: 'f', tries: 0, asked: 0, words: { checks: 'c', remarks: 'r' } };
const land: LandWatch = {
  ...{ id: 'l', by: 'here', way: 'squash', sha: 's1', base: 'main', repo: 'A/a', account: 'me' },
  ...{ branch: true, project: true },
};
const check = (state: string, id = state) =>
  ({ id, name: id, state, url: null, run: 1, actions: true, says: '' }) as any;
const remark = (key: string, known = true) => ({ key, known, said: [] }) as any;
const follow = (over: object = {}, pull: object = {}): Follow => ({
  pull: {
    ...{ number: 1, url: '', state: 'open', draft: false, branch: 'b', base: 'main', sha: 's1' },
    ...pull,
  } as any,
  ...{ merge: 'clean', behind: false, blocked: false, review: null, checks: [], partial: false, remarks: [] },
  ...{ pending: false, auto: false },
  ...over,
});
const off = (what: string, why: string) => ({ do: 'off', what, why });

describe('auto-fix', () => {
  it('waits for every check to end, then hands all the failures at once, once for a commit', () => {
    const checks = [check('failed', 'a'), check('failed', 'b'), check('passed')];
    expect(next({ fix }, follow({ checks }))).toEqual([{ do: 'checks', ids: ['a', 'b'] }]);
    expect(next({ fix }, follow({ checks: [...checks, check('running')] }))).toEqual([]);
    expect(next({ fix }, follow({ checks, pending: true }))).toEqual([]);
    expect(next({ fix: { ...fix, checked: 's1' } }, follow({ checks }))).toEqual([]);
    expect(next({ fix: { ...fix, checked: 's0' } }, follow({ checks }))).toHaveLength(1);
  });
  it('hands the comments of people of the repository, not given yet, and never anyone else’s', () => {
    const remarks = [remark('mine'), remark('new'), remark('stranger', false)];
    expect(next({ fix }, follow({ remarks }), ['mine'])).toEqual([{ do: 'remarks', ids: ['new'] }]);
    expect(next({ fix }, follow({ remarks }), ['mine', 'new'])).toEqual([]);
  });
  it('stops after three tries in a row, which passing checks start again', () => {
    const checks = [check('failed')];
    expect(next({ fix: { ...fix, tries: 3 } }, follow({ checks }))).toEqual([off('fix', 'tries')]);
    expect(next({ fix: { ...fix, asked: 10 } }, follow({ checks }))).toEqual([off('fix', 'tries')]);
    expect(next({ fix: { ...fix, tries: 2 } }, follow({ checks: [check('passed')] }))).toEqual([{ do: 'passed' }]);
  });
});

describe('merge when ready', () => {
  it('merges once everything passed for long enough, and nothing else asks for more', () => {
    const good = { checks: [check('passed'), check('skipped')] };
    expect(next({ land }, follow(good))).toEqual([{ do: 'merge' }]);
    expect(next({ land }, follow(good), [], false)).toEqual([]);
    for (const no of [
      { checks: [check('failed')] },
      { checks: [check('running')] },
      { pending: true },
      { partial: true },
      { merge: 'unknown' },
      { blocked: true },
      { review: 'changes' },
      { review: 'required' },
    ])
      expect(next({ land }, follow({ ...good, ...no }))).toEqual([]);
    // GitHub does it then
    expect(next({ land: { ...land, by: 'github' } }, follow({ auto: true }))).toEqual([]);
  });
  it('goes off when it is not what the person saw any more', () => {
    expect(next({ land }, follow({}, { sha: 's2' }))).toEqual([off('land', 'moved')]);
    expect(next({ land }, follow({}, { base: 'live' }))).toEqual([off('land', 'moved')]);
    expect(next({ land }, follow({}, { draft: true }))).toEqual([off('land', 'draft')]);
    expect(next({ land }, follow({ behind: true }))).toEqual([off('land', 'behind')]);
    expect(next({ land: { ...land, by: 'github' } }, follow())).toEqual([off('land', 'github')]);
  });
  it('waits for what Auto-fix has to do first', () => {
    const f = follow({ remarks: [remark('new')], checks: [check('passed')] });
    expect(next({ fix, land }, f)).toEqual([{ do: 'remarks', ids: ['new'] }]);
  });
});

it('is over with the pull request, and at a clash', () => {
  expect(next({ fix, land }, follow({}, { state: 'merged' }))).toEqual([off('fix', 'merged'), off('land', 'merged')]);
  expect(next({ fix }, follow({}, { state: 'closed' }))).toEqual([off('fix', 'closed')]);
  expect(next({ fix, land }, follow({ merge: 'conflict' }))).toEqual([off('fix', 'conflict'), off('land', 'conflict')]);
});
