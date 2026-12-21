import { describe, expect, it } from 'vitest';
import { runOf } from './AiHelper';
import { readActivity } from './Thread';

describe('the AI helper', () => {
  it('finds the run to stop in the activity', () => {
    expect(runOf(['run 0a1b2c3d', 'Looking at the hooks.'])).toBe('0a1b2c3d');
    expect(runOf(['Looking at the hooks.'])).toBeNull();
  });

  it('splits the activity into what the AI says, what it does and what it looked up (D104)', () => {
    const a = readActivity([
      'run 0a1b2c3d',
      'WebSearch nest events',
      'WebFetch https://docs.nestjs.com/techniques/events',
      'Looking at the hooks.',
      'Read custom/hooks.ts',
      'Edit custom/hooks.ts',
      'The hook now sends an e-mail.',
    ]);
    expect(a.text).toBe('Looking at the hooks.\n\nThe hook now sends an e-mail.');
    expect(a.state).toBe('writing');
    expect(a.detail).toBe('custom/hooks.ts');
    expect(a.query).toBe('nest events');
    expect(a.pages).toEqual(['https://docs.nestjs.com/techniques/events']);
    expect(readActivity(['run x']).state).toBe('thinking');
    expect(readActivity(['$ npm test']).state).toBe('analyzing');
    expect(readActivity(['update custom/routes.ts']).state).toBe('writing');
  });

  it('says a run waits for a free slot until it starts, and never shows the word itself (D130)', () => {
    expect(readActivity(['queued'])).toMatchObject({ queued: true, text: '' });
    expect(readActivity(['queued', 'run x', 'Looking at the hooks.'])).toMatchObject({
      queued: false,
      text: 'Looking at the hooks.',
    });
  });
});
