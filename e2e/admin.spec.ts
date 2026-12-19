/*
 * The back office end to end, in a real browser, against the starter site (fr / en / ar) served by
 * e2e/serve.mjs (DECISIONS.md D32). One signed-in session runs through the screens in order.
 */
import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const state = process.env.E2E_STATE!;
const admin = () =>
  JSON.parse(fs.readFileSync(path.join(state, 'admin.json'), 'utf8')) as { email: string; password: string };
const lastCode = () => {
  const mails = JSON.parse(fs.readFileSync(path.join(state, 'mail.json'), 'utf8')) as { text: string }[];
  return /\b(\d{6})\b/.exec(mails.at(-1)!.text)![1]!;
};

test.describe.configure({ mode: 'serial' });
let page: Page;

test.beforeAll(async ({ browser, baseURL }) => {
  page = await (await browser.newContext({ baseURL, locale: 'fr-FR' })).newPage();
});
test.afterAll(async () => page.context().close());

/** No serious or critical accessibility problem on the screen shown (axe). */
async function accessible(p: Page) {
  // toasts are measured while they fade in (false contrast failures): they are left out
  const r = await new AxeBuilder({ page: p }).exclude('[data-sonner-toaster]').disableRules(['region']).analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

test('signs in with the e-mailed code, into an httpOnly session', async () => {
  const { email, password } = admin();
  await page.goto('sign-in');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByRole('heading', { name: 'Vérifiez vos e-mails' })).toBeVisible();
  await page.getByLabel('Code à 6 chiffres').fill(lastCode());
  await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();
  // the session cookie is not readable by the page
  expect(await page.evaluate(() => document.cookie)).not.toContain('fk_session');
  await accessible(page);
});

test('edits the home page in Arabic, right to left, and the site reads it', async () => {
  await page.goto('pages/home?lang=ar');
  const title = page.getByLabel('Titre').first();
  await expect(title).toHaveAttribute('dir', 'rtl');
  await title.fill('مرحبا بكم في الموقع');
  await page.keyboard.press('Control+s');
  await expect(page.getByRole('button', { name: 'Enregistré' })).toBeVisible();
  const r = await page.request.get('/api/public/pages/home?locale=ar');
  expect((await r.json()).data.hero.title).toBe('مرحبا بكم في الموقع');
  // the other languages are kept (one-language saves, D17)
  const fr = await page.request.get('/api/public/pages/home?locale=fr');
  expect((await fr.json()).data.hero.title).toBe('Bienvenue');
  await accessible(page);
});

test('mirrors the whole interface in Arabic', async () => {
  await page.goto('');
  await page.evaluate(() => localStorage.setItem('fk-admin-locale', 'ar'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { level: 1, name: 'لوحة القيادة' })).toBeVisible();
  const sidebar = await page.locator('[data-slot="sidebar"]').boundingBox();
  const main = await page.locator('main').boundingBox();
  expect(sidebar!.x).toBeGreaterThan(main!.x);
  await page.evaluate(() => localStorage.setItem('fk-admin-locale', 'fr'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});

test('reads well in dark mode, on #191919', async () => {
  await page.goto('');
  await page.evaluate(() => localStorage.setItem('fk-admin-theme', 'dark'));
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe('rgb(25, 25, 25)');
  await accessible(page);
  await page.goto('pages/home');
  await expect(page.getByLabel('Titre').first()).toBeVisible();
  await accessible(page);
  await page.evaluate(() => localStorage.setItem('fk-admin-theme', 'light'));
});

test('creates a news item and finds it in the list', async () => {
  await page.goto('collections/news/new');
  await page.getByLabel('Titre').first().fill('Une première actualité');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page).toHaveURL(/collections\/news\/\d+/);
  await page.goto('collections/news');
  await expect(page.getByText('Une première actualité')).toBeVisible();
});

test('builds a new page from a template and saves a block', async () => {
  await page.goto('custom-pages');
  await page.getByRole('button', { name: 'Nouvelle page' }).click();
  await page.getByLabel('Titre de la page').fill('Notre équipe');
  await page.getByRole('button', { name: 'Créer' }).click();
  await expect(page).toHaveURL(/custom-pages\/\d+/);
  await page
    .getByRole('button', { name: /Ajouter un bloc/ })
    .first()
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button')
    .filter({ hasText: /Texte|Text/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('button', { name: 'Enregistré' })).toBeVisible();
  const id = /custom-pages\/(\d+)/.exec(page.url())![1];
  const saved = await (await page.request.get(`/api/admin/custom-pages/${id}`)).json();
  expect(saved.doc.sections.flatMap((s: any) => s.columns.flat()).length).toBeGreaterThan(0);
  await accessible(page);
});

test('finds and erases a person’s data (law 09-08)', async () => {
  const sent = await page.request.post('/api/public/submissions/contact', {
    data: { name: 'Salma', email: 'salma@example.test', message: 'Bonjour', consent: true },
  });
  expect(sent.ok()).toBe(true);
  await page.goto('privacy?tab=person&email=salma@example.test');
  await expect(page.getByText('1 envoi trouvé')).toBeVisible();
  await page.getByRole('button', { name: 'Effacer ses données' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Effacer ses données' }).click();
  // the toast (its screen-reader copy says it again outside the region)
  await expect(page.getByRole('region', { name: 'Notifications' }).getByText(/1 supprimé/)).toBeVisible();
  await expect(page.getByText('Aucune donnée pour cette adresse.')).toBeVisible();
});
