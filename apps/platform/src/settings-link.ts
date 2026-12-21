/* Opens Settings on one of its sections from anywhere in the platform (the Shell listens). */
export const OPEN_SETTINGS = 'fk-open-settings';

/** `project`: for the Forge section (D134), the project whose settings to show first. */
export function openSettingsAt(section: string, project?: string) {
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS, { detail: project ? { section, project } : section }));
}
