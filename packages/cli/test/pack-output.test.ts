/* npm pack --json's output, read alike from npm 11 (a list) and npm 12 (an object keyed by name). */
import { describe, expect, it } from 'vitest';
import { readPackOutput } from '../src/core.js';

const SCHEMA = { name: '@craeftware/schema', version: '0.9.0', filename: 'craeftware-schema-0.9.0.tgz', files: [] };
const API = { name: '@craeftware/api', version: '0.9.0', filename: 'craeftware-api-0.9.0.tgz', files: [] };
const PACKAGES = {
  '@craeftware/schema': { version: '0.9.0', file: 'craeftware-schema-0.9.0.tgz' },
  '@craeftware/api': { version: '0.9.0', file: 'craeftware-api-0.9.0.tgz' },
};

describe("npm pack's output", () => {
  it('reads npm 11’s list', () => {
    expect(readPackOutput(JSON.stringify([SCHEMA, API]))).toEqual(PACKAGES);
  });

  it('reads npm 12’s object keyed by package name', () => {
    expect(readPackOutput(JSON.stringify({ '@craeftware/schema': SCHEMA, '@craeftware/api': API }))).toEqual(PACKAGES);
  });
});
