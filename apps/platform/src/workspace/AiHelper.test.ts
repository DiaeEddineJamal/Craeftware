import { describe, expect, it } from 'vitest';
import { runOf } from './AiHelper';

describe('the AI helper', () => {
  it('finds the run to stop in the activity', () => {
    expect(runOf(['run 0a1b2c3d', 'Looking at the hooks.'])).toBe('0a1b2c3d');
    expect(runOf(['Looking at the hooks.'])).toBeNull();
  });
});
