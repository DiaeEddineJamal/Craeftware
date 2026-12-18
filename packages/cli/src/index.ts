/* FrescoKit's CLI as a library, for the platform UI (phase 5) and tests. */
export { create, projectName, type CreateOptions } from './create.js';
export { checkModule, CliError, frescokitVersion, readManifest, REPO, type Manifest } from './core.js';
export { applyUpgrade, compareVersions, formatPlan, notesBetween, planUpgrade, type UpgradePlan } from './upgrade.js';
export { checkSiteOptions, FRONTENDS, LOCALES, MODULES, siteSource, type SiteOptions } from './site-template.js';
export type { Stacks } from './core.js';
