/*
 * The project's modules and their code slots, for the core server (DECISIONS.md D52, D54). The
 * platform's module builder keeps this file up to date; you can edit it too:
 *
 *   import testDrives from './test-drives.module.json' with { type: 'json' };
 *   import testDrivesSlot from './test-drives/slot.js';
 *   export const modules = [testDrives as ModuleSpec];
 *   export const slots = [{ name: 'test-drives', slot: testDrivesSlot }];
 */
import type { ModuleSlot } from '@craeftware/api';
import type { ModuleSpec } from '@craeftware/schema';

export const modules: ModuleSpec[] = [];
export const slots: { name: string; slot: ModuleSlot }[] = [];
