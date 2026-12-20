/*
 * The platform's own data, in ~/.frescokit/ (DECISIONS.md D45), never in a client's repository:
 * where new projects go, the projects shown, and per project its production address and canvas.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type ProjectEntry = {
  path: string;
  /** The deployed API, whose /api/health the dashboard pings. */
  url?: string;
  /** Block positions on the canvas, by block id. */
  canvas?: Record<string, { x: number; y: number }>;
};
export type HomeData = {
  projectsDir: string;
  projects: ProjectEntry[];
  /** When the first-launch onboarding was finished (D114). */
  setupDone?: string;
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
      fs.writeFileSync(file + '.tmp', JSON.stringify(d, null, 2) + '\n');
      fs.renameSync(file + '.tmp', file);
      return d;
    },
  };
}
export type Home = ReturnType<typeof createHome>;
