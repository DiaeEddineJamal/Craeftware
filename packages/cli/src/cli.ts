#!/usr/bin/env node
/*
 * craeftware create <folder> --from <starter|path> [--install] [--no-git]
 * craeftware check [folder]
 * craeftware upgrade [folder] [--yes]
 * craeftware generate [folder]
 * craeftware import --from-legacy-engine <backend> <folder> [--name <name>] [--no-git]
 * craeftware import-data <folder> --from <URL> --into <URL> [--uploads <folder>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { BACKENDS, checkModule, CliError, type Stacks } from './core.js';
import { create } from './create.js';
import { generate } from './generate.js';
import { importLegacyData, importLegacyEngine } from './import.js';
import { FRONTENDS, type SiteOptions } from './site-template.js';
import { applyUpgrade, formatPlan, planUpgrade } from './upgrade.js';

const USAGE = `Craeftware

  craeftware create <folder> --from <starter|path to a site>   a new client project
  craeftware create <folder> --name "Acme Motors" --locales fr,ar --modules news,contact
      --privacy-email privacy@acme.ma --privacy-address "Casablanca" [--default fr]
      [--primary #2563eb] [--font Inter] [--logo ./logo.svg] [--frontend by-hand|nextjs|react|html]
      --backend express|nest|spring   the back-end stack (default express)
      --install    run npm install
      --no-git     do not run git init
  craeftware check [folder]   is the project's core intact? (same as its own node core/check.mjs)
  craeftware upgrade [folder]   what moving the core to this Craeftware would change
      --yes        apply it (custom/ is never touched)
  craeftware generate [folder]   a Nest or Spring Boot project's modules written again from their specs
  craeftware import --from-legacy-engine <copy of the backend> <folder>   a project from a Legacy-engine site
      [--name <name>] [--no-git]   (its content model, assembled for Craeftware; then read its IMPORT.md)
  craeftware import-data <folder> --from <copy's database URL> --into <new database URL>
      [--uploads <copy of the uploads folder>]   the content, into an empty database (never production)
`;

async function run(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === 'create') {
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: {
        from: { type: 'string' },
        install: { type: 'boolean' },
        'no-git': { type: 'boolean' },
        name: { type: 'string' },
        locales: { type: 'string' },
        default: { type: 'string' },
        modules: { type: 'string' },
        primary: { type: 'string' },
        font: { type: 'string' },
        logo: { type: 'string' },
        'privacy-email': { type: 'string' },
        'privacy-address': { type: 'string' },
        frontend: { type: 'string' },
        backend: { type: 'string' },
      },
    });
    if (positionals.length !== 1 || (!values.from && !values.name)) throw new CliError(USAGE);
    const list = (s?: string) =>
      s
        ? s
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean)
        : [];
    const locales = list(values.locales ?? 'fr,en,ar') as SiteOptions['locales'];
    const frontend = (values.frontend ?? 'by-hand') as Stacks['frontend'];
    if (!FRONTENDS.includes(frontend)) throw new CliError(`--frontend: one of ${FRONTENDS.join(', ')}`);
    const backend = (values.backend ?? 'express') as Stacks['backend'];
    if (!BACKENDS.includes(backend)) throw new CliError(`--backend: one of ${BACKENDS.join(', ')}`);
    // the logo's file goes in custom/assets, under a name of ours
    let logo = values.logo;
    let assets: Record<string, Uint8Array> | undefined;
    if (logo && !/^[a-z]+:\/\//i.test(logo) && fs.existsSync(logo)) {
      const name = `logo${path.extname(logo).toLowerCase()}`;
      assets = { [name]: fs.readFileSync(logo) };
      logo = `/assets/${name}`;
    }
    const { root, manifest } = await create(positionals[0]!, {
      assets,
      from: values.from,
      stacks: { backend, frontend },
      site: values.from
        ? undefined
        : {
            name: values.name!,
            locales,
            defaultLocale: (values.default ?? locales[0]) as SiteOptions['defaultLocale'],
            modules: list(values.modules) as SiteOptions['modules'],
            brand: { primary: values.primary ?? '#2563eb', font: values.font, logo },
            privacy: { email: values['privacy-email'] ?? '', address: values['privacy-address'] ?? '' },
          },
      install: !!values.install,
      git: !values['no-git'],
    });
    const versions = Object.entries(manifest.packages).map(([n, p]) => `${n} ${p.version}`);
    console.log(`Created ${root} (Craeftware ${manifest.craeftware}: ${versions.join(', ')}).`);
    console.log('Next: npm install, copy .env.example to .env, npm run build, npm start.');
    return 0;
  }
  if (command === 'import') {
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: { 'from-legacy-engine': { type: 'string' }, name: { type: 'string' }, 'no-git': { type: 'boolean' } },
    });
    if (positionals.length !== 1 || !values['from-legacy-engine']) throw new CliError(USAGE);
    const r = await importLegacyEngine({
      from: values['from-legacy-engine'],
      folder: positionals[0]!,
      name: values.name,
      git: !values['no-git'],
    });
    console.log(`Created ${r.root} from the Legacy-engine site. To finish by hand (IMPORT.md):`);
    for (const t of r.todo) console.log(`  ${t}`);
    return 0;
  }
  if (command === 'import-data') {
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: { from: { type: 'string' }, into: { type: 'string' }, uploads: { type: 'string' } },
    });
    if (positionals.length !== 1 || !values.from || !values.into) throw new CliError(USAGE);
    const r = await importLegacyData({
      project: positionals[0]!,
      from: values.from,
      into: values.into,
      uploads: values.uploads,
    });
    for (const [t, n] of Object.entries(r.rows)) console.log(`  ${t}: ${n}`);
    console.log(`  files: ${r.files.copied} copied, ${r.files.missing.length} missing`);
    for (const n of r.notes) console.log(`  note: ${n}`);
    console.log('Written to IMPORT-REPORT.md.');
    return 0;
  }
  if (command === 'check') {
    const { main } = await checkModule();
    return main(path.resolve(rest[0] ?? '.'));
  }
  if (command === 'upgrade') {
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: { yes: { type: 'boolean' } },
    });
    const folder = path.resolve(positionals[0] ?? '.');
    const plan = values.yes ? await applyUpgrade(folder) : await planUpgrade(folder);
    console.log(formatPlan(plan));
    if (!plan.changes.length && !plan.scaffold.length) return 0;
    console.log(
      values.yes
        ? '\nUpgraded. Run npm install and npm run build, then commit core/ and the generated files.'
        : '\nNothing changed yet. Run again with --yes to apply.',
    );
    return 0;
  }
  if (command === 'generate') {
    const r = await generate(path.resolve(rest[0] ?? '.'));
    if (r.backend === 'express')
      console.log(`Nothing to generate: on ${r.backend} the engine serves modules from their specs.`);
    else {
      console.log(`Generated ${r.files.length} core files in core/modules, fingerprinted in core/manifest.json.`);
      for (const f of r.created) console.log(`  created  ${f} (the client's: its code slot)`);
      for (const x of r.retired)
        console.log(
          x.to
            ? `  set aside  ${x.file} → ${x.to} (its module is gone; your code is kept, out of the build)`
            : `  removed  ${x.file} (its module is gone; it was never changed)`,
        );
    }
    return 0;
  }
  console.log(USAGE);
  return command && command !== 'help' && command !== '--help' ? 1 : 0;
}

run(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e) => {
    console.error(e instanceof CliError ? e.message : e);
    process.exit(1);
  },
);
