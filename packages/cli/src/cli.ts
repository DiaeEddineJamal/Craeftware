#!/usr/bin/env node
/*
 * frescokit create <folder> --from <starter|path> [--install] [--no-git]
 * frescokit check [folder]
 * frescokit upgrade [folder] [--yes]
 * frescokit generate [folder]
 */
import { parseArgs } from 'node:util';
import path from 'node:path';
import { BACKENDS, checkModule, CliError, type Stacks } from './core.js';
import { create } from './create.js';
import { generate } from './generate.js';
import { FRONTENDS, type SiteOptions } from './site-template.js';
import { applyUpgrade, formatPlan, planUpgrade } from './upgrade.js';

const USAGE = `FrescoKit

  frescokit create <folder> --from <starter|path to a site>   a new client project
  frescokit create <folder> --name "Acme Motors" --locales fr,ar --modules news,contact
      --privacy-email privacy@acme.ma --privacy-address "Casablanca" [--default fr]
      [--primary #2563eb] [--font Inter] [--logo https://…] [--frontend by-hand|nextjs|react|html]
      --backend express|nest|spring   the back-end stack (default express)
      --install    run npm install
      --no-git     do not run git init
  frescokit check [folder]   is the project's core intact? (same as its own node core/check.mjs)
  frescokit upgrade [folder]   what moving the core to this FrescoKit would change
      --yes        apply it (custom/ is never touched)
  frescokit generate [folder]   a Nest project's modules written again from custom/modules/*.module.json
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
    const { root, manifest } = await create(positionals[0]!, {
      from: values.from,
      stacks: { backend, frontend },
      site: values.from
        ? undefined
        : {
            name: values.name!,
            locales,
            defaultLocale: (values.default ?? locales[0]) as SiteOptions['defaultLocale'],
            modules: list(values.modules) as SiteOptions['modules'],
            brand: { primary: values.primary ?? '#2563eb', font: values.font, logo: values.logo },
            privacy: { email: values['privacy-email'] ?? '', address: values['privacy-address'] ?? '' },
          },
      install: !!values.install,
      git: !values['no-git'],
    });
    const versions = Object.entries(manifest.packages).map(([n, p]) => `${n} ${p.version}`);
    console.log(`Created ${root} (FrescoKit ${manifest.frescokit}: ${versions.join(', ')}).`);
    console.log('Next: npm install, copy .env.example to .env, npm run build, npm start.');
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
