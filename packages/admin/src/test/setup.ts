/*
 * Before every admin test: motion's animations are skipped. happy-dom cancels the Web Animations
 * motion starts, which surfaces as unhandled AbortErrors; the tests check states, not motion.
 * After each one, what it rendered is removed, so the next starts from an empty page.
 */
import { cleanup } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach } from 'vitest';

MotionGlobalConfig.skipAnimations = true;
// one that repeats for ever (the caret of the password field) starts all the same: its end is not an error
const { cancel } = Animation.prototype;
Animation.prototype.cancel = function () {
  this.finished.catch(() => {});
  cancel.call(this);
};
afterEach(cleanup);
