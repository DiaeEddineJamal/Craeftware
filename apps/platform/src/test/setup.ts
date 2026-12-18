/* Before every platform UI test: motion's animations are skipped (happy-dom cancels them). */
import { MotionGlobalConfig } from 'motion/react';

MotionGlobalConfig.skipAnimations = true;
