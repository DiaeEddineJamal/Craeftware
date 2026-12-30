/*
 * The back office end to end, in a real browser, against the starter site (fr / en / ar) served by
 * e2e/serve.mjs (DECISIONS.md D32). One signed-in session runs through the screens in order.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const state = process.env.E2E_STATE!;
const admin = () =>
  JSON.parse(fs.readFileSync(path.join(state, 'admin.json'), 'utf8')) as { email: string; password: string };
const lastMail = () =>
  (JSON.parse(fs.readFileSync(path.join(state, 'mail.json'), 'utf8')) as { to: string; text: string }[]).at(-1)!;
const lastCode = () => /\b(\d{6})\b/.exec(lastMail().text)![1]!;
const lastLink = () => /https?:\/\/\S+#token=\S+/.exec(lastMail().text)![0];
/** The same server with a client's identity (e2e/serve.mjs). */
const branded = `http://localhost:${process.env.E2E_BRAND_PORT ?? 4306}/admin/`;

test.describe.configure({ mode: 'serial' });
let page: Page;

test.beforeAll(async ({ browser, baseURL }) => {
  page = await (await browser.newContext({ baseURL, locale: 'fr-FR' })).newPage();
});
test.afterAll(async () => page.context().close());

/** No serious or critical accessibility problem on the screen shown (axe). */
async function accessible(p: Page) {
  // a text measured while it fades in is too pale: the entrances end first
  await p.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
  );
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

test('edits the home page in Arabic, right to left, and the site changes on Publish', async () => {
  await page.goto('pages/home?lang=ar');
  const title = page.getByLabel('Titre').first();
  await expect(title).toHaveAttribute('dir', 'rtl');
  await title.fill('مرحبا بكم في الموقع');
  await page.keyboard.press('Control+s');
  await expect(page.getByRole('button', { name: 'Enregistré' })).toBeVisible();
  await expect(page.getByText('Modifications non publiées')).toBeVisible();
  const online = async () =>
    (await (await page.request.get('/api/public/pages/home?locale=ar')).json()).data.hero.title;
  expect(await online()).toBe('أهلا وسهلا');
  await page.getByRole('button', { name: 'Publier' }).click();
  await expect(page.getByRole('button', { name: 'Publié' })).toBeVisible();
  expect(await online()).toBe('مرحبا بكم في الموقع');
  // the other languages are kept (one-language saves, D17)
  const fr = await page.request.get('/api/public/pages/home?locale=fr');
  expect((await fr.json()).data.hero.title).toBe('Bienvenue');
  await accessible(page);
});

test('previews the page as it is typed, in the language edited, without saving it', async () => {
  await page.goto('pages/home?lang=ar');
  await page.getByRole('button', { name: 'Aperçu' }).click();
  const site = page.frameLocator('iframe[title="Aperçu"][aria-hidden="false"]');
  await expect(site.locator('html')).toHaveAttribute('dir', 'rtl');
  const title = page.getByLabel('Titre').first();
  for (const text of ['عنوان أول', 'عنوان ثان']) {
    await title.fill(text);
    await expect(site.getByRole('heading', { name: text })).toBeVisible();
  }
  const saved = await (await page.request.get('/api/admin/pages/home?locale=ar')).json();
  expect(saved.data.hero.title).toBe('مرحبا بكم في الموقع');
  // left without saving
  await page.getByRole('button', { name: 'Plus d’actions' }).click();
  await page.getByRole('menuitem', { name: 'Abandonner les modifications' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Abandonner les modifications' }).click();
  await expect(title).toHaveValue('مرحبا بكم في الموقع');
});

test('warns the second of two people who edit the same page', async () => {
  await page.goto('pages/home');
  const title = page.getByLabel('Titre').first();
  await expect(title).toHaveValue('Bienvenue');
  await page.request.put('/api/admin/pages/home?locale=fr', {
    headers: { origin: new URL(page.url()).origin },
    data: { data: { hero: { title: 'Écrit ailleurs' }, news: { title: '', items: [] } } },
  });
  await title.fill('Écrit ici');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Quelqu’un d’autre a modifié ce contenu' });
  await expect(dialog).toContainText('Bandeau › Titre');
  await accessible(page);
  await dialog.getByRole('button', { name: 'Prendre sa version' }).click();
  await expect(title).toHaveValue('Écrit ailleurs');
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

test('creates a news item, publishes it, and finds it again in the bin once deleted', async () => {
  await page.goto('collections/news/new');
  await page.getByLabel('Titre').first().fill('Une première actualité');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page).toHaveURL(/collections\/news\/\d+/);
  const online = async () => (await page.request.get('/api/public/collections/news/une-premiere-actualite')).status();
  expect(await online()).toBe(404);
  await page.getByRole('button', { name: 'Publier' }).click();
  await expect(page.getByRole('button', { name: 'Publié' })).toBeVisible();
  expect(await online()).toBe(200);
  await page.goto('collections/news');
  await page.getByRole('button', { name: 'Actions pour « Une première actualité »' }).click();
  await page.getByRole('menuitem', { name: 'Supprimer' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click();
  await expect(page.getByRole('link', { name: 'Une première actualité' })).toHaveCount(0);
  await page.goto('bin');
  await page.getByRole('button', { name: 'Restaurer « Une première actualité »' }).click();
  await expect(page.getByText('La corbeille est vide')).toBeVisible();
  await page.goto('collections/news');
  await expect(page.getByRole('link', { name: 'Une première actualité' })).toBeVisible();
  // back, but not online
  expect(await online()).toBe(404);
  await accessible(page);
});

test('edits and publishes from a phone', async () => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('');
  await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Pages', exact: true }).click();
  await page.getByRole('link', { name: /^Contact/ }).click();
  await page.getByLabel('Titre').first().fill('Nous écrire');
  for (const name of ['Enregistrer', 'Publier', 'Aperçu']) {
    const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
    expect(box.x, name).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, name).toBeLessThanOrEqual(375);
    expect(box.y + box.height, name).toBeLessThanOrEqual(812);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await accessible(page);
  await page.getByRole('button', { name: 'Publier' }).click();
  await expect(page.getByRole('button', { name: 'Publié' })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });
});

test('builds a new page from a template and saves a block', async () => {
  await page.goto('pages');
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

/** The built page open in the editor, as the public API gives it, once published. */
async function publishedBlocks() {
  await page.getByRole('button', { name: 'Publier' }).click();
  await expect(page.getByRole('button', { name: 'Publié' })).toBeVisible();
  const id = /custom-pages\/(\d+)/.exec(page.url())![1];
  const { route } = await (await page.request.get(`/api/admin/custom-pages/${id}`)).json();
  const online = await page.request.get(`/api/public/custom-pages/resolve?path=${encodeURIComponent(route)}`);
  return (await online.json()).doc.sections.flatMap((s: any) => s.columns.flat()) as { type: string; data: any }[];
}

test('adds a FAQ to a page, moves a question with the keyboard, and publishes it', async () => {
  await page.goto('pages');
  await page.getByRole('button', { name: 'Nouvelle page' }).click();
  await page.getByLabel('Titre de la page').fill('Aide');
  await page.getByRole('button', { name: 'Créer' }).click();
  await expect(page).toHaveURL(/custom-pages\/\d+/);
  await page
    .getByRole('button', { name: /Ajouter un bloc/ })
    .first()
    .click();
  await page.getByRole('textbox', { name: 'Rechercher un bloc' }).fill('questions');
  await accessible(page);
  await page.keyboard.press('Enter');
  const list = page.getByRole('group', { name: 'Questions' });
  for (const q of ['Où êtes-vous ?', 'Livrez-vous ?']) {
    await list.getByRole('button', { name: 'Ajouter : question' }).click();
    await list.getByLabel('Question', { exact: true }).last().fill(q);
  }
  // both items fold, then the second goes first: Space, up, Space
  for (const q of ['Où êtes-vous ?', 'Livrez-vous ?']) await list.getByRole('button', { name: q, exact: true }).click();
  const handle = list.getByRole('button', { name: 'Déplacer « Livrez-vous ? »' });
  await handle.focus();
  await page.keyboard.press('Space');
  await expect(page.getByText('« Livrez-vous ? » est pris.')).toBeAttached();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByText('« Livrez-vous ? » est à la place de « Où êtes-vous ? ».')).toBeAttached();
  await page.keyboard.press('Space');
  await expect(list.getByRole('listitem').first()).toContainText('Livrez-vous ?');
  await accessible(page);
  const faq = (await publishedBlocks()).find((b) => b.type === 'faq')!;
  expect(faq.data.items.map((x: any) => x.question)).toEqual(['Livrez-vous ?', 'Où êtes-vous ?']);
});

test('puts a video of the library in a hero, and publishes it', async () => {
  // the start of an MP4: enough for the library, which reads the first bytes
  const bytes = Buffer.concat([
    Buffer.from('000000186674797069736f6d0000020069736f6d69736f32', 'hex'),
    Buffer.alloc(2000),
  ]);
  await page.goto('pages');
  await page.getByRole('button', { name: 'Nouvelle page' }).click();
  await page.getByLabel('Titre de la page').fill('Accueil en vidéo');
  await page.getByText('Page d’accueil', { exact: true }).click();
  await page.getByRole('button', { name: 'Créer' }).click();
  await expect(page).toHaveURL(/custom-pages\/\d+/);
  await page.getByText('Grand bandeau', { exact: true }).click();
  await page.getByRole('button', { name: 'Choisir une vidéo' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('dialog').getByRole('button', { name: 'Ajouter des fichiers' }).click();
  await (await chooser).setFiles({ name: 'atelier.mp4', mimeType: 'video/mp4', buffer: bytes });
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByLabel('Description de la vidéo').fill('L’atelier au travail');
  await expect(page.getByRole('button', { name: 'Automatique, sans le son' })).toHaveAttribute('aria-pressed', 'true');
  await accessible(page);
  const hero = (await publishedBlocks()).find((b) => b.type === 'hero')!;
  expect(hero.data.video).toMatchObject({ alt: 'L’atelier au travail', playback: 'auto', loop: true });
  expect(hero.data.video.src).toMatch(/^\/uploads\/atelier-.+\.mp4$/);
  const part = await page.request.get(hero.data.video.src, { headers: { range: 'bytes=0-99' } });
  expect(part.status()).toBe(206);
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

test('lists every page once, and the old address of built pages leads there', async () => {
  await page.goto('custom-pages');
  await expect(page).toHaveURL(/\/admin\/pages$/);
  await expect(page.getByRole('link', { name: /^Contact/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Aide/ })).toBeVisible();
  await accessible(page);
});

test('says what was done in sentences, by kind, with the way to it', async () => {
  await page.goto('activity');
  const line = page.getByRole('listitem').filter({ hasText: 'E2E a publié la page Contact' });
  await expect(line.first()).toBeVisible();
  await accessible(page);
  await line.first().getByRole('link', { name: 'Contact' }).click();
  await expect(page).toHaveURL(/pages\/contact$/);
});

test('invites a colleague, who chooses a password, forgets it and chooses another', async ({ browser, baseURL }) => {
  await page.goto('team');
  await page.getByRole('button', { name: 'Inviter par e-mail' }).click();
  await page.getByRole('dialog').getByLabel('E-mail').fill('sara@example.test');
  await page.getByRole('dialog').getByRole('button', { name: 'Envoyer l’invitation' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(lastMail().to).toBe('sara@example.test');

  const hers = await (await browser.newContext({ baseURL, locale: 'fr-FR' })).newPage();
  const enter = async (password: string) => {
    await hers.getByLabel('E-mail').fill('sara@example.test');
    await hers.getByLabel('Mot de passe', { exact: true }).fill(password);
    await hers.getByRole('button', { name: 'Continuer' }).click();
  };
  const [first, second] = [0, 1].map(() => crypto.randomBytes(12).toString('base64url')) as [string, string];
  const invitation = lastLink();
  await hers.goto(invitation);
  // the secret leaves the address at once
  await expect(hers).toHaveURL(/invitation$/);
  await hers.getByLabel('Votre nom').fill('Sara');
  await hers.getByLabel('Nouveau mot de passe').fill(first);
  await accessible(hers);
  await hers.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(hers.getByRole('heading', { name: 'Votre compte est prêt' })).toBeVisible();

  await hers.goto('sign-in');
  await hers.getByRole('link', { name: 'Mot de passe oublié ?' }).click();
  // both pages have that field: this one's button first, or the one being left is filled
  await expect(hers.getByRole('button', { name: 'Envoyer le lien' })).toBeVisible();
  await hers.getByLabel('E-mail').fill('sara@example.test');
  await accessible(hers);
  await hers.getByRole('button', { name: 'Envoyer le lien' }).click();
  await expect(hers.getByRole('heading', { name: 'Vérifiez vos e-mails' })).toBeVisible();
  await expect.poll(() => lastMail().text).toContain('/reset#token=');
  const reset = lastLink();
  await hers.goto(reset);
  await hers.getByLabel('Nouveau mot de passe').fill(second);
  await hers.getByRole('button', { name: 'Enregistrer le mot de passe' }).click();
  await expect(hers.getByRole('heading', { name: 'Mot de passe changé' })).toBeVisible();
  for (const used of [reset, invitation]) {
    await hers.goto('about:blank');
    await hers.goto(used);
    await expect(hers.getByRole('heading', { name: 'Ce lien ne marche plus' })).toBeVisible();
  }

  // the first password is no longer one; the second still asks for the code
  await hers.goto('sign-in');
  await enter(first);
  await expect(hers.getByRole('alert')).toBeVisible();
  await enter(second);
  await expect(hers.getByRole('heading', { name: 'Vérifiez vos e-mails' })).toBeVisible();
  await hers.getByLabel('Code à 6 chiffres').fill(lastCode());
  await expect(hers.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();
  await hers.context().close();
});

test('shows the client’s identity before anyone signs in, from the first paint', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'fr-FR', viewport: { width: 1440, height: 900 } });
  const p = await context.newPage();
  const refused: string[] = [];
  p.on('console', (m) => m.type() === 'error' && refused.push(m.text()));
  // before any script: what the server sent is already in the client's look
  const html = await (await p.request.get(branded + 'sign-in')).text();
  expect(html).toContain('<title>Café Zellige</title>');
  await p.goto(branded + 'sign-in');
  await expect(p.getByRole('heading', { name: 'Connexion' })).toBeVisible();
  await expect(p.getByText('La maison du thé')).toBeVisible();
  await expect(p.getByRole('img', { name: 'Café Zellige' }).first()).toBeVisible();
  expect(await p.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(true);
  expect(await p.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('Lora');
  await accessible(p);
  await p.getByRole('button', { name: 'العربية' }).click();
  await expect(p.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(p.getByText('بيت الشاي')).toBeVisible();
  await accessible(p);
  // nothing the content security policy had to stop
  expect(refused.filter((x) => /security policy/i.test(x))).toEqual([]);
  await context.close();
});
