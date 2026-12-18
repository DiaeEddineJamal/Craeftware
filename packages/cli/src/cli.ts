#!/usr/bin/env node
/*
 * frescokit create <folder> --from <starter|path> [--install] [--no-git]
 * frescokit check [folder]
 * frescokit upgrade [folder] [--yes]
 */
import { parseArgs } from 'node:util';
import path from 'node:path';
import { checkModule, CliError } from './core.js';
import { create } from './create.js';
import { applyUpgrade, formatPlan, planUpgrade } from './upgrade.js';

const USAGE = `FrescoKit

  frescokit create <folder> --from <starter|path to a site>   a new client project
      --install    run npm install
      --no-git     do not run git init
  frescokit check [folder]   is the project's core intact? (same as its own node core/check.mjs)
  frescokit upgrade [folder]   what moving the core to this FrescoKit would change
      --yes        apply it (custom/ is never touched)
`;

async function run(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === 'create') {
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: { from: { type: 'string' }, install: { type: 'boolean' }, 'no-git': { type: 'boolean' } },
    });
    if (positionals.length !== 1 || !values.from) throw new CliError(USAGE);
    const { root, manifest } = await create(positionals[0]!, {
      from: values.from,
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
    if (!plan.changes.length) return 0;
    console.log(
      values.yes
        ? '\nUpgraded. Run npm install and npm run build, then commit core/ and the generated files.'
        : '\nNothing changed yet. Run again with --yes to apply.',
    );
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
