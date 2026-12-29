/*
 * The desktop app's extras (DECISIONS.md D111), for the very same screens: inside the app (Tauri) they
 * offer native folder pickers and updates from the GitHub releases; in a browser none of this is
 * shown. Tauri's libraries load only inside the app.
 */

/** Whether these screens run inside the Cræftware desktop app. */
export const inDesktop = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** The app's own version, which only the desktop app has (the core of client projects has its own). */
export async function appVersion(): Promise<string | null> {
  if (!inDesktop()) return null;
  const { getVersion } = await import('@tauri-apps/api/app');
  return getVersion();
}

/** The system's folder picker; null when cancelled or in a browser. */
export async function pickFolder(title: string): Promise<string | null> {
  if (!inDesktop()) return null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const picked = await open({ directory: true, multiple: false, title });
  return typeof picked === 'string' ? picked : null;
}

export type UpdateInfo = { version: string; date?: string; notes?: string };

/** Asks the GitHub releases for a newer version; null when this one is the latest. */
export async function checkUpdate(): Promise<
  | (UpdateInfo & {
      download(onProgress: (p: number) => void): Promise<void>;
      install(): Promise<void>;
    })
  | null
> {
  const { check } = await import('@tauri-apps/plugin-updater');
  const update = await check();
  if (!update) return null;
  return {
    version: update.version,
    date: update.date,
    notes: update.body,
    // in two steps (D202): what runs is stopped between them, as the installer ends the app at once on Windows
    install: () => update.install(),
    async download(onProgress) {
      let total = 0;
      let done = 0;
      await update.download((e) => {
        if (e.event === 'Started') total = e.data.contentLength ?? 0;
        if (e.event === 'Progress') {
          done += e.data.chunkLength;
          if (total) onProgress(Math.min(1, done / total));
        }
      });
    },
  };
}

/** Asks `may` each time the window is about to close (D202); it stays open on a no. Returns how to stop asking. */
export async function beforeClose(
  may: () => Promise<boolean>,
  /** The words of the menu beside the clock when the window only hides there (D210); null when it closes. */
  tray: () => { open: string; quit: string } | null = () => null,
): Promise<() => void> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const { emit, listen } = await import('@tauri-apps/api/event');
  const closing = await getCurrentWindow().onCloseRequested(async (e) => {
    // the app closes the window itself when no page takes this up (lib.rs)
    void emit('close-heard');
    const words = tray();
    if (words) {
      e.preventDefault();
      return void emit('to-tray', [words.open, words.quit]);
    }
    if (!(await may())) e.preventDefault();
  });
  // Quit, from the menu there: the window comes back only for the question
  const quitting = await listen('quit-asked', async () => {
    void emit('close-heard');
    const show = setTimeout(() => void emit('from-tray'), 600);
    const yes = await may();
    clearTimeout(show);
    if (yes) await getCurrentWindow().destroy();
  });
  return () => {
    closing();
    quitting();
  };
}

/** Minimize, maximize, close or move the window (D203): its bar is the page's own. */
export function windowDo(what: 'minimize' | 'toggleMaximize' | 'close' | 'startDragging') {
  void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow()[what]());
}

/** Tells whether the window fills the screen, now and at each change; returns how to stop. */
export function windowIs(maximized: (yes: boolean) => void): () => void {
  let stopped = false;
  let stop = () => {};
  void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
    const w = getCurrentWindow();
    const look = async () => {
      const yes = await w.isMaximized();
      if (!stopped) maximized(yes);
    };
    await look();
    stop = await w.onResized(() => void look());
    if (stopped) stop();
  });
  return () => {
    stopped = true;
    stop();
  };
}

/** Restarts the app on its new version. */
export async function relaunch() {
  const { relaunch: again } = await import('@tauri-apps/plugin-process');
  await again();
}

const AUTO_KEY = 'fk-platform-update-auto';
/** Whether the app looks for an update when it opens (on by default). */
export const autoUpdateCheck = () => localStorage.getItem(AUTO_KEY) !== 'off';
export const setAutoUpdateCheck = (on: boolean) => localStorage.setItem(AUTO_KEY, on ? 'on' : 'off');

/**
 * Choose a folder with the system's own picker (D114): the app's dialog in the desktop app, otherwise
 * the one the platform's server opens on this computer. Null when cancelled; throws picker_unsupported
 * where there is none (then the folder is typed).
 */
export async function browseFolder(title: string, start?: string): Promise<string | null> {
  if (inDesktop()) return pickFolder(title);
  const { api } = await import('@/api');
  return (await api<{ path: string | null }>('/api/system/pick-folder', { body: { title, start } })).path;
}

/**
 * Open a local page in its own window (D115): a window of the app in the desktop app, a new tab in
 * a browser.
 */
export async function openWindow(url: string, title: string) {
  if (!inDesktop()) {
    window.open(url, '_blank', 'noopener');
    return;
  }
  const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
  new WebviewWindow(`preview-${Date.now()}`, { url, title, width: 1280, height: 820 });
}
