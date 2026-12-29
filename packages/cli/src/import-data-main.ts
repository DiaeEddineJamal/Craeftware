/*
 * The data copy of `craeftware import-data`, in its own process (import.ts, importLegacyData): its
 * options come in CRAEFTWARE_IMPORT, its report goes to stdout as JSON. Exit 2: a refusal to show
 * as it is (CliError); 1: a failure.
 */
import { CliError } from './core.js';
import { runImportData } from './import.js';

try {
  const report = await runImportData(JSON.parse(process.env.CRAEFTWARE_IMPORT ?? '{}'));
  process.stdout.write(JSON.stringify(report));
} catch (e) {
  process.stderr.write(e instanceof CliError ? e.message : String((e as Error)?.stack ?? e));
  process.exit(e instanceof CliError ? 2 : 1);
}
