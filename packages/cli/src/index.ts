/* Craeftware's CLI as a library, for the platform UI (phase 5) and tests. */
export { create, projectName, type CreateOptions } from './create.js';
export {
  BACKENDS,
  checkModule,
  CliError,
  craeftwareVersion,
  parseManifest,
  readManifest,
  REPO,
  type Manifest,
} from './core.js';
export { generate, generateNest, readSpecs } from './generate.js';
export {
  importLegacyData,
  importLegacyEngine,
  withJsExtensions,
  type DataReport,
  type LegacyImport,
} from './import.js';
export { deployGuide, deployManifest, parseEnvExample, type DeployManifest, type EnvVar } from './deploy.js';
export { applyUpgrade, compareVersions, formatPlan, notesBetween, planUpgrade, type UpgradePlan } from './upgrade.js';
export {
  checkSiteOptions,
  FRONTENDS,
  LOCALES,
  MODULES,
  siteBrandProblems,
  siteSource,
  type SiteOptions,
} from './site-template.js';
export {
  BrandError,
  checkBrand,
  readBrand,
  readBrandAsset,
  saveBrandAsset,
  writeBrand,
  type BrandSite,
  type BrandState,
} from './brand.js';
export type { Stacks } from './core.js';
