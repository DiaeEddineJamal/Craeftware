import { describe, expect, it } from 'vitest';
import { buttonClass } from './button';

describe('the primary button', () => {
  it('darkens on hover instead of fading toward the page (text contrast stays at 4.5:1 or more)', () => {
    const cls = buttonClass();
    expect(cls).toContain('hover:bg-[color-mix(in_oklab,var(--primary)_85%,black)]');
    expect(cls).not.toContain('hover:bg-primary/90');
  });
});
