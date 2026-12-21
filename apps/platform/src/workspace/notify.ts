/*
 * System notifications for Forge (DECISIONS.md D136), off until the person turns them on in Settings →
 * Forge: when a run ends or the AI asks something while Forge's window is in the background. In the
 * desktop app, Tauri's notification plugin; in a browser, the Notification API (its permission is asked
 * when the switch is turned on). Clicking a browser notification brings Forge forward on the conversation;
 * the desktop app's notifications cannot report a click on Windows, so they only tell.
 */
import { inDesktop } from '@/desktop';

/** Whether this window can show system notifications at all. */
export const notificationsAvailable = () => inDesktop() || typeof Notification !== 'undefined';

/** Whether the person can see Forge now: then nothing is sent. */
export const forgeInView = () => document.visibilityState === 'visible' && document.hasFocus();

/** Asks for the permission (when the switch is turned on); true when notifications may be shown. */
export async function allowNotifications(): Promise<boolean> {
  if (inDesktop()) {
    try {
      const n = await import('@tauri-apps/plugin-notification');
      if (await n.isPermissionGranted()) return true;
      return (await n.requestPermission()) === 'granted';
    } catch {
      return false;
    }
  }
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission()) === 'granted';
}

/**
 * Shows a notification when Forge is not in view. `tag`: one per conversation, so a newer one replaces
 * the last. `open`: what a click does, after the window comes forward (where the platform reports it).
 */
export async function notify(o: { title: string; body?: string; tag?: string; open?(): void }) {
  if (forgeInView()) return;
  if (inDesktop()) {
    try {
      const n = await import('@tauri-apps/plugin-notification');
      if (await n.isPermissionGranted()) n.sendNotification({ title: o.title, ...(o.body ? { body: o.body } : {}) });
    } catch {
      // the app without the plugin: nothing to show
    }
    return;
  }
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const shown = new Notification(o.title, { ...(o.body ? { body: o.body } : {}), ...(o.tag ? { tag: o.tag } : {}) });
  shown.onclick = () => {
    window.focus();
    o.open?.();
    shown.close();
  };
}
