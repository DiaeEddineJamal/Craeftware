/*
 * Before every admin test: motion's animations are skipped. happy-dom cancels the Web Animations
 * motion starts, which surfaces as unhandled AbortErrors; the tests check states, not motion.
 */
import { MotionGlobalConfig } from 'motion/react';

MotionGlobalConfig.skipAnimations = true;
