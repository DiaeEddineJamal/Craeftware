/*
 * The platform end to end (PLAN-phase-5), in a real browser, against e2e/platform-serve.mjs: the
 * session, the empty dashboard, a new client from the wizard (generated and installed for real),
 * its canvas and side panel, the code tab's read-only core, the upgrades view, a module built with
 * the module builder and shown on the canvas, a (fake) AI CLI's proposal applied, then dark mode and Arabic, each screen checked with axe.
 */
import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const base = `http://localhost:${process.env.E2E_PLATFORM_PORT ?? 4302}`;
const token = () => fs.readFileSync(path.join(process.env.E2E_PLATFORM_STATE!, 'token'), 'utf8');

test.describe.configure({ mode: 'serial' });
let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await (await browser.newContext({ baseURL: base, locale: 'fr-FR' })).newPage();
});
test.afterAll(async () => page.context().close());

/** No serious or critical accessibility problem on the screen shown (axe). */
async function accessible(p: Page) {
  const r = await new AxeBuilder({ page: p })
    // the code editor is Monaco's own; toasts are measured while they fade
    .exclude('.monaco-editor')
    .exclude('[role="region"][aria-label="Notifications"]')
    .disableRules(['region'])
    .analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

test('says to open the address the terminal printed, without it', async () => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Ouvrez l’adresse du terminal' })).toBeVisible();
});

test('shows no clients yet, accessibly', async () => {
  await page.goto(`/?token=${token()}`);
  await expect(page.getByRole('heading', { name: 'Clients', level: 1 })).toBeVisible();
  await expect(page.getByText('Aucun client pour l’instant', { exact: true })).toBeVisible();
  await accessible(page);
});

// the first-launch onboarding (D114), opened as Settings → Run setup again does: every step, accessibly
test('walks through the first-launch setup, accessibly', async () => {
  await page.goto('/setup');
  await expect(page.getByRole('heading', { name: 'Bienvenue dans FrescoKit' })).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: /^(Suivant)/ }).click();
  await expect(page.getByRole('heading', { name: 'Les outils de vos projets' })).toBeVisible();
  await expect(page.getByText('Node.js', { exact: true })).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: /^(Suivant|Continuer quand même)/ }).click();
  await expect(page.getByRole('heading', { name: 'Écrire avec l’IA' })).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: /^Suivant/ }).click();
  await expect(page.getByRole('heading', { name: 'Où vont vos projets' })).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: /^Suivant/ }).click();
  await expect(page.getByRole('heading', { name: 'Tout est prêt' })).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: /Aller au tableau de bord/ }).click();
  await expect(page.getByRole('heading', { name: 'Clients', level: 1 })).toBeVisible();
});

test('creates a client with the wizard, generated and installed', async () => {
  test.setTimeout(10 * 60_000);
  await page.getByRole('link', { name: 'Nouveau client' }).first().click();
  await page.getByLabel('Nom du client').fill('Atlas Café');
  await expect(page.getByText(/atlas-cafe$/)).toBeVisible();
  await accessible(page);
  const next = page.getByRole('button', { name: 'Suivant' });
  await next.click(); // stacks
  await expect(page.getByRole('radio', { name: /Nest/ })).toBeEnabled();
  await expect(page.getByRole('radio', { name: /Spring Boot/ })).toBeEnabled();
  await next.click(); // modules
  await next.click(); // brand
  await next.click(); // languages
  await next.click(); // personal data
  await page.getByLabel('Adresse', { exact: true }).fill('Rabat, Maroc');
  await page.getByLabel('E-mail pour les droits des personnes').fill('privacy@atlas.example');
  await next.click(); // generate
  await accessible(page);
  await page.getByRole('button', { name: 'Générer le projet' }).click();
  await page.waitForURL(/\/projects\/[0-9a-f]{12}$/, { timeout: 9 * 60_000 });
  await expect(page.getByRole('heading', { name: 'atlas-cafe', level: 1 })).toBeVisible();
});

test('maps the project’s real blocks, and shows one in the side panel', async () => {
  await expect(page.getByText('Constructeur de pages')).toBeVisible({ timeout: 120_000 });
  for (const block of ['Connexion', 'Accueil', 'Actualités', 'Contact'])
    await expect(page.getByText(block).first()).toBeVisible();
  await page.getByRole('group', { name: /Collection: Actualités/ }).click();
  const panel = page.getByRole('complementary', { name: 'Actualités' });
  await expect(panel.getByText('custom/site/index.ts')).toBeVisible();
  await expect(panel.getByText('slug: text')).toBeVisible();
  await accessible(page);
});

test('opens core files read-only in the code tab', async () => {
  await page.getByRole('tab', { name: 'Code' }).click();
  await page.getByRole('treeitem', { name: 'CLAUDE.md' }).click();
  await expect(page.getByText('Cœur, lecture seule')).toBeVisible();
  await page.getByRole('treeitem', { name: 'custom' }).click();
  await accessible(page);
});

test('finds the new project up to date in the upgrades view', async () => {
  await page.getByRole('tab', { name: 'Mises à jour' }).click();
  await expect(page.getByText(/Le cœur est à jour avec ce FrescoKit/)).toBeVisible({ timeout: 120_000 });
  await accessible(page);
});

test('builds a module, and finds it on the canvas', async () => {
  test.setTimeout(3 * 60_000);
  await page.getByRole('tab', { name: 'Modules' }).click();
  await expect(page.getByText('Aucun module pour l’instant.')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Nouveau module' }).click();
  await page.getByLabel('Identifiant').fill('test-drives');
  await page.getByLabel('Nom (pluriel) (Français)').fill('Essais');
  await page.getByLabel('Nom (singulier) (Français)').fill('Essai');
  await page.getByLabel('Libellé (Français)').fill('Client');
  await accessible(page);
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('test-drives · v1.0.0')).toBeVisible({ timeout: 120_000 });
  await page.getByRole('tab', { name: 'Carte' }).click();
  await expect(page.getByText('module v1.0.0')).toBeVisible({ timeout: 120_000 });
  await page.getByRole('group', { name: /Collection: Essais/ }).click();
  await expect(
    page.getByRole('complementary', { name: 'Essais' }).getByText('custom/modules/test-drives.module.json · v1.0.0'),
  ).toBeVisible();
});

test('helps write code with a (fake) AI CLI, applying only what the rules allow', async () => {
  test.setTimeout(2 * 60_000);
  // the header's button opens the Atelier on this project (D103, D107, D115); the sidebar has its own way in
  await page.getByRole('main').getByRole('link', { name: 'Atelier', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Atelier', level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/\/atelier\//);
  const sheet = page.getByRole('main').last();
  // Rare UI's AI kit (D104): the model picker and the prompt box
  await expect(sheet.getByRole('button', { name: 'IA : Claude Code' })).toBeVisible();
  await sheet.getByLabel('Ce que vous voulez').fill('un hook pour les essais');
  await accessible(page);
  await sheet.getByRole('button', { name: 'Lancer' }).click();
  await sheet.getByRole('button', { name: 'Relire les changements' }).click({ timeout: 60_000 });
  await expect(sheet.getByText('Changements proposés')).toBeVisible();
  await expect(sheet.getByRole('checkbox', { name: 'custom/hooks.ts' })).toBeChecked();
  await expect(sheet.getByRole('checkbox', { name: 'core/server.ts' })).toBeDisabled();
  await expect(sheet.getByText('Le cœur de FrescoKit : jamais modifié ici.')).toBeVisible();
  await expect(sheet.getByText('+// written by the fake Claude Code: un hook pour les essais')).toBeVisible();
  await accessible(page);
  await sheet.getByRole('button', { name: 'Appliquer (2)' }).click();
  await expect(page.getByText('2 fichiers écrits dans le projet.', { exact: false }).first()).toBeVisible();
  await expect(sheet.getByText('2 fichiers appliqués')).toBeVisible();

  // the conversation goes on with Codex, which sees what Claude Code did (D105)
  await sheet.getByRole('button', { name: 'IA : Claude Code' }).click();
  await sheet.getByRole('option', { name: 'Codex CLI' }).click();
  await sheet.getByLabel('Ce que vous voulez').fill('une route pour les essais');
  await sheet.getByRole('button', { name: 'Lancer' }).click();
  await expect(sheet.getByText('I can see 1 earlier requests.')).toBeVisible({ timeout: 60_000 });
  await accessible(page);

  // the list: named from the first request, renamed in place, deleted in place
  const list = page.getByRole('navigation', { name: 'Conversations' });
  await expect(list.getByRole('link', { name: /un hook pour les essais/ })).toBeVisible();
  await list.getByRole('button', { name: 'Renommer « un hook pour les essais »' }).click();
  await list.getByLabel('Renommer').fill('Essais');
  await list.getByLabel('Renommer').press('Enter');
  await expect(list.getByRole('link', { name: /Essais/ })).toBeVisible();
  await list.getByRole('button', { name: 'Supprimer « Essais »' }).click();
  await list.getByRole('button', { name: 'Supprimer la conversation' }).click();
  await expect(list.getByText('Pas encore de conversation')).toBeVisible();
});

// the Atelier's panels (D115): instructions and memory, a real terminal, the browser
test("opens the Atelier's memory, terminal and browser, accessibly", async () => {
  test.setTimeout(2 * 60_000);
  await page.getByRole('button', { name: 'Instructions et mémoire' }).click();
  const panel = page.getByRole('dialog', { name: 'Instructions et mémoire' });
  await panel.getByRole('tab', { name: /Mémoire/ }).click();
  await panel.getByRole('textbox', { name: 'Ajouter une note' }).fill('Les prix sont en dirhams.');
  await panel.getByRole('button', { name: 'Ajouter une note' }).click();
  await expect(panel.getByText('Les prix sont en dirhams.')).toBeVisible();
  await accessible(page);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  const terminal = page.getByRole('region', { name: 'Terminal' });
  await terminal.getByLabel('Commande').fill('echo bonjour-atelier');
  await terminal.getByLabel('Commande').press('Enter');
  await expect(terminal.getByText(/^bonjour-atelier$/m).first()).toBeVisible({ timeout: 20_000 });
  await accessible(page);
  await page.getByRole('button', { name: 'Terminal', exact: true }).click();

  await page.getByRole('button', { name: 'Navigateur', exact: true }).click();
  const browser = page.getByRole('region', { name: 'Navigateur' });
  await expect(browser.getByLabel('Adresse locale')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Navigateur', exact: true }).click();
});

test('reads well in dark mode and in Arabic', async () => {
  await page.evaluate(() => {
    localStorage.setItem('fk-platform-theme', 'dark');
    localStorage.setItem('fk-platform-locale', 'ar');
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveClass(/dark/);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe('rgb(25, 25, 25)');
  await expect(page.getByRole('heading', { name: 'العملاء', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'atlas-cafe' })).toBeVisible();
  await accessible(page);
  await page.getByRole('link', { name: 'atlas-cafe' }).first().click();
  await expect(page.getByText('منشئ الصفحات')).toBeVisible({ timeout: 120_000 });
  await accessible(page);
  await page.getByRole('tab', { name: 'الوحدات' }).click();
  await expect(page.getByText('test-drives · v1.0.0')).toBeVisible();
  await accessible(page);
  await page.evaluate(() => {
    localStorage.setItem('fk-platform-theme', 'light');
    localStorage.setItem('fk-platform-locale', 'fr');
  });
});
