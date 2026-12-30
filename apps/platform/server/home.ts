/*
 * The platform's own data, in ~/.craeftware/ (DECISIONS.md D45), never in a client's repository:
 * where new projects go, the projects shown, and per project its production address and canvas.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ForgeGlobal, ForgeProject } from './forge-settings.js';
import { keepLast, readSaved, replaceFile } from './replace.js';
import type { SpeechSettings } from './speech.js';

export type ProjectEntry = {
  path: string;
  /**
   * 'scratch' for a project from scratch (D126): any folder, with no template, that only Forge works on.
   * Missing means a Craeftware template project, so older platform.json files keep working.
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
  /** The installation it was finished for (D219): a new one, made by hand, shows it again. */
  setupFor?: string;
  /** Forge's own settings, for all projects (D134). */
  forge?: ForgeGlobal;
  /** What Chat starts with (D198): its AI, models and connectors, as a project's. */
  chats?: ForgeProject;
  /** The speech model in use and the language spoken (D193). */
  speech?: SpeechSettings;
};

/**
 * The folder of the platform's data under the user's folder. Until 0.12.0 it was ~/.frescokit (D218): it takes the
 * new name once, and a link stays under the old one, as working copies and conversations keep whole addresses. While
 * something holds it open it is used where it is. The desktop app does the same first (desktop/src-tauri/src/old_names.rs).
 */
export function homeIn(user: string): string {
  const [home, old] = [path.join(user, '.craeftware'), path.join(user, '.frescokit')];
  if (fs.existsSync(home) || !fs.lstatSync(old, { throwIfNoEntry: false })?.isDirectory()) return home;
  try {
    fs.renameSync(old, home);
  } catch {
    return old;
  }
  try {
    fs.symlinkSync(home, old, 'junction');
  } catch {
    // only what was kept with its whole address misses it
  }
  return home;
}
export const defaultHome = () => process.env.CRAEFTWARE_HOME ?? process.env.FRESCOKIT_HOME ?? homeIn(os.homedir());

/**
 * Which installation of the desktop app this is (D219): the time of the mark its installer leaves beside it when a
 * person runs it, and leaves alone when the app updates itself (desktop/src-tauri/nsis/hooks.nsh).
 */
export function installationIn(dir: string): string | undefined {
  const mark = fs.statSync(path.join(dir, 'installed.txt'), { throwIfNoEntry: false });
  return mark && String(mark.mtimeMs);
}

const clientsIn = (name: string) => path.join(os.homedir(), name, 'clients');
const same = (a: string, b: string) => path.relative(a, b) === '';

export function createHome(dir: string) {
  const file = path.join(dir, 'platform.json');
  const read = (): HomeData => {
    const d = readSaved<HomeData>(file, { projectsDir: clientsIn('Craeftware'), projects: [] });
    // the folder suggested before the name Craeftware (D219); the projects in it keep their own whole addresses
    return same(d.projectsDir, clientsIn('FrescoKit')) ? { ...d, projectsDir: clientsIn('Craeftware') } : d;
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
      keepLast(file);
      replaceFile(file, JSON.stringify(d, null, 2) + '\n');
      return d;
    },
  };
}
export type Home = ReturnType<typeof createHome>;
