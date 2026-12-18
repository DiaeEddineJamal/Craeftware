/* FrescoKit's CLI as a library, for the platform UI (phase 5) and tests. */
export { create, projectName, type CreateOptions } from './create.js';
export { CliError, readManifest, type Manifest } from './core.js';
export { applyUpgrade, compareVersions, formatPlan, notesBetween, planUpgrade, type UpgradePlan } from './upgrade.js';
