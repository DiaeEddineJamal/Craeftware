/*
 * The platform's own data, in ~/.frescokit/ (DECISIONS.md D45), never in a client's repository:
 * where new projects go, the projects shown, and per project its production address and canvas.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ForgeGlobal, ForgeProject } from './forge-settings.js';
import { replaceFile } from './replace.js';
import type { SpeechSettings } from './speech.js';

export type ProjectEntry = {
  path: string;
  /**
   * 'scratch' for a project from scratch (D126): any folder, with no template, that only Forge works on.
   * Missing means a FrescoKit template project, so older platform.json files keep working.
   */
  kind?: 'scratch';
  /** A project from scratch's name, as typed when it was made (D126). */
  name?: string;
  /** The deployed API, whose /api/health the dashboard pings. */
  url?: string;
  /** Block positions on the canvas, by block id. */
  canvas?: Record<string, { x: number; y: number }>;
  /**
   * Its database when it runs here (D117): the platform's local PostgreSQL by default, or a hosted one
   * (Supabase, Neon) by its connection string, kept here and never in the client's repository.
   */
  database?: { kind: 'local' } | { kind: 'hosted'; provider: 'supabase' | 'neon' | 'other'; url: string };
  /** The person accepted that its dev command uses whatever its own files point to (D151). */
  versionOk?: boolean;
  /** Forge's settings for this project (D134): each one missing is the same as all projects'. */
  forge?: ForgeProject;
};
export type HomeData = {
  projectsDir: string;
  projects: ProjectEntry[];
  /** When the first-launch onboarding was finished (D114). */
  setupDone?: string;
  /** Forge's own settings, for all projects (D134). */
  forge?: ForgeGlobal;
  /** What Chat starts with (D198): its AI, models and connectors, as a project's. */
  chats?: ForgeProject;
  /** The speech model in use and the language spoken (D193). */
  speech?: SpeechSettings;
};

export const defaultHome = () => process.env.FRESCOKIT_HOME ?? path.join(os.homedir(), '.frescokit');

export function createHome(dir: string) {
  const file = path.join(dir, 'platform.json');
  const read = (): HomeData => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return { projectsDir: path.join(os.homedir(), 'FrescoKit', 'clients'), projects: [] };
    }
  };
  return {
    /** The folder itself: other platform data (the AI conversations, D105) lives beside platform.json. */
    dir,
    read,
    /** Change the data and save it (written to a temporary file, then renamed: never half-written). */
    update(change: (d: HomeData) => void): HomeData {
      const d = read();
      change(d);
      fs.mkdirSync(dir, { recursive: true });
      replaceFile(file, JSON.stringify(d, null, 2) + '\n');
      return d;
    },
  };
}
export type Home = ReturnType<typeof createHome>;
