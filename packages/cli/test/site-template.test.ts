/*
 * The new client wizard's site definitions (site-template.ts): every choice gives a definition the
 * engine accepts (it is imported and run through defineSite), in the chosen languages only.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { Site } from '@craeftware/schema';
import { readManifest } from '../src/core.js';
import { create } from '../src/create.js';
import {
  brandSource,
  checkSiteOptions,
  siteBrandProblems,
  siteSource,
  type SiteOptions,
} from '../src/site-template.js';

// inside the repository, so the generated file resolves @craeftware/schema
const tmp = fs.mkdtempSync(path.join(import.meta.dirname, '.generated-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const base: SiteOptions = {
  name: 'Acmé Motors',
  locales: ['fr', 'en', 'ar'],
  defaultLocale: 'fr',
  modules: ['news', 'contact', 'newsletter'],
  brand: { primary: '#0F766E', font: 'Inter', logo: '/assets/logo.svg' },
  privacy: { address: 'Casablanca, Maroc', email: 'privacy@acme.ma' },
};

let n = 0;
async function load(o: SiteOptions): Promise<{ site: Site; source: string }> {
  const source = siteSource(o);
  const file = path.join(tmp, `site-${n++}.ts`);
  fs.writeFileSync(file, source);
  return { site: (await import(file)).site, source };
}

describe('the wizard’s site definitions', () => {
  it('with every module, in three languages: what the engine accepts', async () => {
    const { site } = await load(base);
    expect(site.name).toBe('Acmé Motors');
    expect(site.locales.map((l) => [l.code, l.dir])).toEqual([
      ['fr', 'ltr'],
      ['en', 'ltr'],
      ['ar', 'rtl'],
    ]);
    expect(site.pages.map((p) => p.slug)).toEqual(['home', 'contact']);
    expect(site.collections.map((c) => c.name)).toEqual(['news']);
    expect(site.forms.map((f) => f.type)).toEqual(['contact', 'newsletter']);
    // the home page's hero takes an image or a video
    const hero = site.pages[0]!.sections[0]!;
    expect(hero.fields.map((x) => x.type)).toEqual(['text', 'textarea', 'image', 'video', 'link']);
    expect(site.pages[0]!.defaults.hero.video).toMatchObject({ src: '', playback: 'auto', loop: true });
    expect(site.settings.map((s) => s.key)).toEqual(['site', 'header', 'footer', 'contact', 'seo']);
    expect(site.settingsDef('seo')!.defaults.titlePattern).toBe('{page} | Acmé Motors');
    expect(site.settingsDef('contact')!.fields.map((x) => x.name)).toContain('social');
    expect(site.settingsDef('header')!.defaults.nav).toHaveLength(2);
    expect(site.builder.blocks.map((b) => b.type)).toContain('cards');
    expect(site.brand).toEqual({
      name: 'Acmé Motors',
      colors: { primary: '#0f766e' },
      font: 'Inter',
      logo: '/assets/logo.svg',
    });
    expect(site.privacy?.controller.email).toBe('privacy@acme.ma');
  });

  it('writes the identity as data a tool can change (custom/brand.json)', () => {
    // Inter is one of the back office's fonts; another one is kept for whoever builds the site
    expect(JSON.parse(brandSource(base))).toEqual({
      name: 'Acmé Motors',
      logo: '/assets/logo.svg',
      colors: { primary: '#0f766e' },
      font: 'inter',
    });
    expect(JSON.parse(brandSource({ ...base, brand: { primary: '#000000', font: 'Futura' } }))).toEqual({
      name: 'Acmé Motors',
      colors: { primary: '#000000' },
    });
  });

  it('refuses a logo on another website: the back office could not show it', () => {
    const problems = checkSiteOptions({ ...base, brand: { primary: '#000000', logo: 'https://cdn.acme.ma/l.svg' } });
    expect(problems.join()).toContain('add the picture as a file');
  });

  it('refuses a name the Brand screen could not save again, even without a logo', () => {
    const brand = { primary: '#000000' };
    expect(checkSiteOptions({ ...base, brand, name: 'x'.repeat(81) }).join()).toContain('brand.name: A text of 80');
    expect(checkSiteOptions({ ...base, brand, name: 'Acme\u202e' }).join()).toContain('brand.name');
    expect(siteBrandProblems({ ...base, brand, name: 'x'.repeat(81) })).toMatchObject([{ path: 'name', code: 'text' }]);
    expect(checkSiteOptions({ ...base, brand, name: 'x'.repeat(80) })).toEqual([]);
  });

  it('with nothing chosen, in one language: a home page and the always-on parts only', async () => {
    const { site, source } = await load({ ...base, locales: ['ar'], defaultLocale: 'ar', modules: [] });
    expect(site.pages.map((p) => p.slug)).toEqual(['home']);
    expect(site.collections).toEqual([]);
    expect(site.forms).toEqual([]);
    expect(site.settingsDef('header')!.defaults.nav).toEqual([]);
    expect(source).not.toMatch(/\b(fr|en): '/);
    expect(source).toContain("ar: 'الرئيسية'");
  });

  it('keeps quotes in names working', async () => {
    const { site } = await load({ ...base, name: "L'Atelier d'Ali", modules: ['contact'] });
    expect(site.name).toBe("L'Atelier d'Ali");
    expect(site.brand.name).toBe("L'Atelier d'Ali");
  });

  it('says what is wrong with the choices', () => {
    expect(
      checkSiteOptions({
        ...base,
        name: ' ',
        locales: ['fr'],
        defaultLocale: 'en',
        brand: { primary: 'blue' },
        privacy: { address: '', email: 'nope' },
      }),
    ).toEqual([
      'name is required',
      'defaultLocale must be one of the locales',
      'brand.primary: a colour like #2563eb',
      'privacy.address is required',
      'privacy.email: an e-mail address',
    ]);
  });

  it('creates a project from them, its stacks in the manifest, and refuses bad ones before writing', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'craeftware-wizard-'));
    try {
      const { root } = await create(path.join(dir, 'acme'), {
        site: base,
        assets: { 'logo.svg': new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>') },
        stacks: { backend: 'express', frontend: 'nextjs' },
        git: false,
      });
      expect(readManifest(root).stacks).toEqual({ backend: 'express', frontend: 'nextjs' });
      expect(fs.readFileSync(path.join(root, 'custom/site/index.ts'), 'utf8')).toContain("name: 'Acmé Motors'");
      expect(JSON.parse(fs.readFileSync(path.join(root, 'custom/brand.json'), 'utf8')).logo).toBe('/assets/logo.svg');
      await expect(
        create(path.join(dir, 'unsafe'), {
          site: base,
          assets: { 'logo.svg': new TextEncoder().encode('<svg onload="alert(1)"/>') },
          git: false,
        }),
      ).rejects.toThrow(/SVG holds code/);
      await expect(
        create(path.join(dir, 'bad'), { site: { ...base, privacy: { address: '', email: '' } }, git: false }),
      ).rejects.toThrow(/privacy.address is required/);
      expect(fs.existsSync(path.join(dir, 'bad'))).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
