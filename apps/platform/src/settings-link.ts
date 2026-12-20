/* Opens Settings on one of its sections from anywhere in the platform (the Shell listens). */
export const OPEN_SETTINGS = 'fk-open-settings';

export function openSettingsAt(section: string) {
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS, { detail: section }));
}
