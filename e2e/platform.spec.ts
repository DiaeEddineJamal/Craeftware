/*
 * The platform end to end (PLAN-phase-5), in a real browser, against e2e/platform-serve.mjs: the
 * session, the empty dashboard, a new client from the wizard (generated and installed for real),
 * its canvas and side panel, the code tab's read-only core, the upgrades view, its identity in the Brand tab, a module built with
 * the module builder and shown on the canvas, a (fake) AI CLI's proposal applied, then dark mode and Arabic, each screen checked with axe.
 */
import { execFileSync } from 'node:child_process';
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
  // measure what is shown, not a fade in progress (CI's faster runner caught a sidebar item mid-fade)
  // (looping ones, like the orbs and spinners, never end and are left out)
  await p.waitForFunction(
    () =>
      document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
    null,
    { timeout: 5_000 },
  );
  await p.waitForTimeout(350);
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
  await expect(page.getByRole('heading', { name: 'Projets', level: 1 })).toBeVisible();
  await expect(page.getByText('Aucun client pour l’instant', { exact: true })).toBeVisible();
  await accessible(page);
});

// the first-launch onboarding (D114), opened as Settings → Run setup again does: every step, accessibly
test('walks through the first-launch setup, accessibly', async () => {
  test.setTimeout(3 * 60_000);
  await page.goto('/setup');
  await expect(page.getByRole('heading', { name: 'Bienvenue dans FrescoKit' })).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: /^(Suivant)/ }).click();
  await expect(page.getByRole('heading', { name: 'Les outils de vos projets' })).toBeVisible();
  // each tool is asked its version: slow on a busy computer
  await expect(page.getByText('Node.js', { exact: true })).toBeVisible({ timeout: 60_000 });
  await accessible(page);
  await page.getByRole('button', { name: /^(Suivant|Continuer quand même)/ }).click();
  await expect(page.getByRole('heading', { name: 'Écrire avec l’IA' })).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: /^Suivant/ }).click();
  // dictation, optional (D193)
  await expect(page.getByRole('heading', { name: 'Dicter vos messages' })).toBeVisible();
  await expect(page.getByRole('listitem', { name: 'Parakeet v3' })).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: /^Passer/ }).click();
  await expect(page.getByRole('heading', { name: 'Où vont vos projets' })).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: /^Suivant/ }).click();
  await expect(page.getByRole('heading', { name: 'Tout est prêt' })).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: /Aller au tableau de bord/ }).click();
  await expect(page.getByRole('heading', { name: 'Projets', level: 1 })).toBeVisible();
});

test('creates a client with the wizard, generated and installed', async () => {
  test.setTimeout(10 * 60_000);
  // a new project starts with a choice (D126): the template, then the wizard
  await page.getByRole('link', { name: 'Nouveau projet' }).first().click();
  await expect(page.getByRole('heading', { name: 'Nouveau projet', level: 1 })).toBeVisible();
  await accessible(page);
  await page.getByRole('link', { name: /Depuis le modèle FrescoKit/ }).click();
  await page.getByLabel('Nom du client').fill('Atlas Café');
  await expect(page.getByText(/atlas-cafe$/)).toBeVisible();
  await accessible(page);
  const next = page.getByRole('button', { name: 'Suivant', exact: true });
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
  // a new project's page reads its site through the project's own build: slow on a busy machine
  await expect(page.getByRole('heading', { name: 'atlas-cafe', level: 1 })).toBeVisible({ timeout: 60_000 });
});

test('maps the project’s real blocks, and shows one in the side panel', async () => {
  test.setTimeout(3 * 60_000);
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
  await page
    .getByRole('complementary', { name: 'FrescoKit' })
    .getByRole('button', { name: 'Code', exact: true })
    .click();
  await page.getByRole('treeitem', { name: 'CLAUDE.md' }).click();
  await expect(page.getByText('Cœur, lecture seule')).toBeVisible();
  await page.getByRole('treeitem', { name: 'custom' }).click();
  await accessible(page);
});

test('finds the new project up to date in the upgrades view', async () => {
  test.setTimeout(3 * 60_000);
  await page
    .getByRole('complementary', { name: 'FrescoKit' })
    .getByRole('button', { name: 'Mises à jour', exact: true })
    .click();
  await expect(page.getByText(/Le cœur est à jour avec ce FrescoKit/)).toBeVisible({ timeout: 120_000 });
  await accessible(page);
});

// the client's identity (D167): changed in the form, seen at once in the back office's own page, then saved
test('sets the client’s identity, with a preview that follows, accessibly', async () => {
  test.setTimeout(3 * 60_000);
  await page
    .getByRole('complementary', { name: 'FrescoKit' })
    .getByRole('button', { name: 'Identité', exact: true })
    .click();
  const button = page.frameLocator('iframe').getByText('Continuer', { exact: true });
  await expect(button).toBeVisible({ timeout: 60_000 });
  await page.locator('#brand-colors-primary').fill('#0f766e');
  await expect(button).toHaveCSS('background-color', 'rgb(15, 118, 110)');
  await page.getByRole('button', { name: 'Page de connexion' }).click();
  await page.getByLabel('Titre').fill('Bienvenue à l’Atlas');
  await expect(page.frameLocator('iframe').getByText('Bienvenue à l’Atlas')).toBeAttached();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('button', { name: 'Masquer « Corbeille »' }).click();
  await expect(page.getByText('3 modifications non enregistrées')).toBeVisible();
  await accessible(page);
  await page.keyboard.press('Control+s');
  await expect(page.getByText(/^Enregistré dans le projet/)).toBeVisible({ timeout: 30_000 });
  const file = path.join(process.env.E2E_PLATFORM_STATE!, 'clients', 'atlas-cafe', 'custom', 'brand.json');
  const brand = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(brand).toMatchObject({ colors: { primary: '#0f766e' }, signIn: { title: { fr: 'Bienvenue à l’Atlas' } } });
  expect(brand.menu).toContainEqual({ key: 'bin', hidden: true });
});

test('builds a module, and finds it on the canvas', async () => {
  test.setTimeout(3 * 60_000);
  await page
    .getByRole('complementary', { name: 'FrescoKit' })
    .getByRole('button', { name: 'Modules', exact: true })
    .click();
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
  await page
    .getByRole('complementary', { name: 'FrescoKit' })
    .getByRole('button', { name: 'Carte', exact: true })
    .click();
  await expect(page.getByText('module v1.0.0')).toBeVisible({ timeout: 120_000 });
  await page.getByRole('group', { name: /Collection: Essais/ }).click();
  await expect(
    page.getByRole('complementary', { name: 'Essais' }).getByText('custom/modules/test-drives.module.json · v1.0.0'),
  ).toBeVisible();
});

test('helps write code with a (fake) AI CLI, applying only what the rules allow', async () => {
  test.setTimeout(2 * 60_000);
  // the header's button opens the Atelier on this project (D103, D107, D115); the sidebar has its own way in
  await page.getByRole('main').getByRole('link', { name: 'Sinopis', exact: true }).click();
  // the bar has the conversation's name (D203)
  await expect(page.getByRole('heading', { name: 'Nouvelle conversation', level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/\/atelier\//);
  // one sidebar (D177), on its Code side: the conversations take the projects' place
  await expect(page.locator('aside[data-slot="sidebar"]')).toHaveCount(1);
  await expect(
    page.getByRole('navigation', { name: 'Studio, Chat ou Code' }).getByRole('link', { name: 'Code' }),
  ).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('navigation', { name: 'Conversations' })).toBeVisible();
  const sheet = page.getByRole('main').last();
  // Rare UI's AI kit (D104): the model picker and the prompt box
  await expect(sheet.getByRole('button', { name: /^Modèle par défaut/ })).toBeVisible();
  await sheet.getByLabel('Ce que vous voulez').fill('un hook pour les essais');
  await accessible(page);
  await sheet.getByRole('button', { name: 'Lancer' }).click();
  await sheet.getByRole('button', { name: 'Relire les changements' }).click({ timeout: 60_000 });
  // the changes in a tab beside the conversation (D203)
  const changes = page.getByRole('region', { name: 'Changements proposés' });
  await expect(changes).toBeVisible();
  await expect(changes.getByRole('checkbox', { name: 'custom/hooks.ts' })).toBeChecked();
  // a core change is allowed but starts unticked, with its warning (D116)
  await expect(changes.getByRole('checkbox', { name: 'core/server.ts' })).not.toBeChecked();
  await expect(
    changes.getByText('Le cœur de FrescoKit : la prochaine mise à niveau remplacera ce changement.'),
  ).toBeVisible();
  await changes.getByRole('button', { name: 'custom/hooks.ts', exact: true }).click();
  await expect(changes.getByText('+// written by the fake Claude Code: un hook pour les essais')).toBeVisible();
  await accessible(page);
  // a new file outside custom/ is allowed now (D116); this one stays out
  await changes.getByRole('checkbox', { name: 'AI.md', exact: true }).click();
  await changes.getByRole('button', { name: 'Appliquer (2)' }).click();
  // what is not ticked goes: said first (D205)
  await expect(page.getByText(/^Ce qui n’est pas coché sera abandonné.*core\/server\.ts/)).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Appliquer et abandonner le reste' }).click();
  await expect(page.getByText('2 fichiers écrits dans le projet.', { exact: false }).first()).toBeVisible();
  await expect(sheet.getByText('2 fichiers appliqués')).toBeVisible();

  // the conversation goes on with Codex, which sees what Claude Code did (D105)
  // one menu for the AI, its model and its effort (D116): Codex's tab, its default model
  await sheet.getByRole('button', { name: /^Modèle par défaut/ }).click();
  await page.getByRole('tab', { name: /Codex/ }).click();
  await page.getByRole('radio', { name: 'Modèle par défaut' }).click();
  await page.keyboard.press('Escape');
  await sheet.getByLabel('Ce que vous voulez').fill('une route pour les essais');
  await sheet.getByRole('button', { name: 'Lancer' }).click();
  await expect(sheet.getByText('I can see 1 earlier requests.')).toBeVisible({ timeout: 60_000 });
  await accessible(page);

  // the projects as folders (D116): the conversation, named from the first request, inside its project
  const tree = page.getByRole('navigation', { name: 'Conversations' });
  await expect(tree.getByText(/un hook pour les essais/).first()).toBeVisible();
});

// the Atelier's panels (D115): the activity (D196) with its instructions and memory, the tasks (D195), a real
// terminal, the browser
test("opens the Atelier's memory, terminal and browser, accessibly", async () => {
  test.setTimeout(2 * 60_000);
  // each from the bar's button, then from the + beside the tabs (D203)
  const openTab = async (name: string) => {
    const more = page.getByRole('button', { name: 'Ouvrir un autre onglet' });
    if (await more.isVisible()) await more.click();
    else await page.getByRole('button', { name: 'Panneau de droite' }).click();
    await page.getByRole('menuitem', { name, exact: true }).click();
  };
  await openTab('Activité');
  const activity = page.getByRole('region', { name: 'Activité' });
  await expect(activity.getByText('Branche')).toBeVisible();
  await accessible(page);
  await activity.getByRole('button', { name: /^Mémoire/ }).click();
  const panel = page.getByRole('dialog', { name: 'Instructions et mémoire' });
  // the dialog (D116): a note added, then listed and shown
  await panel.getByRole('button', { name: 'Tous les projets' }).click();
  await accessible(page);
  await panel.getByRole('button', { name: /^Ce projet/ }).click();
  await panel.getByRole('button', { name: 'Ajouter une note' }).click();
  await panel.getByRole('textbox').fill('Les prix sont en dirhams.');
  await panel.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(panel.getByRole('heading', { name: 'Les prix sont en dirhams.' })).toBeVisible();
  await accessible(page);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Fermer Activité' }).click();

  await openTab('Tâches en arrière-plan');
  await expect(page.getByRole('region', { name: 'Tâches en arrière-plan' })).toBeVisible();
  await accessible(page);

  await openTab('Terminal');
  const terminal = page.getByRole('region', { name: 'Terminal' });
  await terminal.getByLabel('Commande').fill('echo bonjour-atelier');
  await terminal.getByLabel('Commande').press('Enter');
  await expect(terminal.getByText(/^bonjour-atelier$/m).first()).toBeVisible({ timeout: 20_000 });
  await accessible(page);

  await openTab('Discussion parallèle');
  await expect(page.getByLabel('Posez une question')).toBeVisible();
  await accessible(page);
  await openTab('Navigateur');
  const browser = page.getByRole('region', { name: 'Navigateur' });
  await expect(browser.getByLabel('Adresse locale')).toBeVisible();
  await accessible(page);
  // the sidebar closed is gone whole, and comes over the page at the window's edge
  const side = page.locator('aside[data-slot="sidebar"]');
  await page.getByRole('button', { name: 'Afficher ou masquer la barre latérale' }).click();
  await expect.poll(async () => (await side.boundingBox())?.width).toBe(0);
  await page.mouse.move(400, 300);
  await page.mouse.move(1, 300);
  await expect(page.getByRole('link', { name: 'Studio' })).toBeInViewport();
  await accessible(page);
  await page.mouse.move(600, 300);
  await expect(page.getByRole('link', { name: 'Studio' })).not.toBeInViewport();
  await page.getByRole('button', { name: 'Afficher ou masquer la barre latérale' }).click();
  while (await page.getByRole('tab').count())
    await page
      .getByRole('button', { name: /^Fermer / })
      .first()
      .click();
});

// Chat (D198): a message with no project, the artifact it makes beside it, its library, its memory, a private chat
test('chats with no project, and keeps what is made, accessibly', async () => {
  test.setTimeout(5 * 60_000);
  await page.getByRole('navigation', { name: 'Studio, Chat ou Code' }).getByRole('link', { name: 'Chat' }).click();
  await expect(page.getByRole('heading', { name: 'À quoi pensons-nous ?' })).toBeVisible();
  await accessible(page);
  await page
    .getByLabel('Ce que vous voulez')
    .fill('write plan.md: # Le plan\\nUn pain.\nwrite page.html: <title>Compteur</title><p>Bonjour</p>');
  await page.getByRole('button', { name: 'Lancer' }).click();
  const panel = page.getByRole('region', { name: 'Artefacts' });
  // the document opens by itself; the page from its card
  await expect(panel.getByText('Un pain.')).toBeVisible({ timeout: 60_000 });
  await accessible(page);
  await page.getByRole('button', { name: /^Compteur/ }).click();
  // in its frame, which has no origin and no network
  await expect(panel.frameLocator('iframe').getByText('Bonjour')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: /^Le plan Document/ }).click();
  await expect(panel.getByText('Un pain.')).toBeVisible();
  await panel.getByRole('button', { name: 'Modifier' }).click();
  await panel.getByRole('textbox').fill('# Le plan\n\nDeux pains.');
  await panel.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(panel.getByText('Version 2 sur 2')).toBeVisible();
  await expect(panel.getByText('Deux pains.')).toBeVisible();
  await accessible(page);

  // a Word document, the very file, shown and taken; a presentation; a workbook
  const say = async (text: string) => {
    await page.getByLabel('Ce que vous voulez').fill(text);
    await page.getByRole('button', { name: 'Lancer' }).click();
  };
  await say('write lettre.docx.md: # La lettre\\n\\nBonjour à tous.');
  await expect(panel.getByText('Bonjour à tous.')).toBeVisible({ timeout: 60_000 });
  await accessible(page);
  const taken = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Exporter' }).click();
  await page.getByRole('menuitem', { name: /Word/ }).click();
  const file = await taken;
  expect(file.suggestedFilename()).toBe('lettre.docx');
  expect(fs.readFileSync(await file.path()).toString('latin1', 0, 2)).toBe('PK');
  await say(
    'write deck.pptx.json: {"title":"Le pain","slides":[{"title":"Le pain"},{"title":"Pourquoi","points":["Bon"]}]}',
  );
  await expect(panel.frameLocator('iframe').getByText('Pourquoi')).toBeVisible({ timeout: 60_000 });
  await accessible(page);
  await say(
    'write couts.xlsx.json: {"sheets":[{"name":"Couts","columns":["Article","Prix"],"rows":[["Farine",3],["Double","=B2*2"]]}]}',
  );
  await expect(panel.getByRole('cell', { name: '6', exact: true })).toBeVisible({ timeout: 60_000 });
  await accessible(page);
  await say('write contrat.pdf.md: # Contrat\\n\\nEntre nous.');
  await expect(panel.locator('canvas').first()).toBeVisible({ timeout: 60_000 });

  const nav = page.getByRole('navigation', { name: 'Chats' });
  await nav.getByRole('link', { name: 'Artefacts' }).click();
  await expect(page.getByRole('link', { name: /Compteur/ })).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Sélectionner' }).click();
  await page.getByRole('checkbox', { name: /^Compteur/ }).click();
  await page.getByRole('button', { name: 'Déplacer' }).click();
  await page.getByRole('menuitem', { name: 'Nouveau dossier' }).click();
  await page.getByLabel('Nom du dossier').fill('Essais');
  await page.getByRole('button', { name: 'Créer', exact: true }).click();
  await expect(page.getByRole('link', { name: /Essais/ })).toBeVisible();
  await accessible(page);
  await page.getByRole('link', { name: /Essais/ }).click();
  await expect(page.getByRole('link', { name: /Compteur/ })).toBeVisible();
  await nav.getByRole('link', { name: 'Mémoire' }).click();
  await page.getByRole('button', { name: 'Ajouter une note' }).click();
  await page.getByLabel('Ce qu’il faut retenir').fill('Tient une boulangerie.');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Tient une boulangerie.')).toBeVisible();
  await accessible(page);

  await page.goto('/chat?private');
  await page.getByLabel('Ce que vous voulez').fill('reply <<Rien de gardé.>>');
  await page.getByRole('button', { name: 'Lancer' }).click();
  await expect(page.getByText('Rien de gardé.', { exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(nav.getByText(/Rien de gardé/)).toHaveCount(0);
  // the three words are whole at the narrowest the sidebar gets
  const words = page.getByRole('navigation', { name: 'Studio, Chat ou Code' });
  await page.evaluate(() => localStorage.setItem('fk-platform-sidebar-width', '100'));
  await page.goto('/chat');
  await expect(words).toBeVisible();
  const cut = await words.evaluate((n) => {
    const edge = n.getBoundingClientRect();
    return Array.from(n.querySelectorAll('a')).filter((a) => {
      const r = a.getBoundingClientRect();
      return a.scrollWidth > a.clientWidth || r.left < edge.left - 0.5 || r.right > edge.right + 0.5;
    }).length;
  });
  expect(cut).toBe(0);
  await page.evaluate(() => localStorage.removeItem('fk-platform-sidebar-width'));
});

// a project from scratch (D126): a name, a new folder, then Sinopis, with no sections under it in the sidebar
test('makes a project from scratch and opens it in Sinopis, accessibly', async () => {
  await page.goto('/new');
  await page.getByRole('link', { name: /De zéro/ }).click();
  await expect(page.getByRole('heading', { name: 'De zéro', level: 1 })).toBeVisible();
  await page.getByLabel('Nom du projet').fill('Bac à sable');
  await expect(page.getByText(/bac-a-sable$/)).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Créer et ouvrir dans Sinopis' }).click();
  await page.waitForURL(/\/atelier\/[0-9a-f]{12}$/);
  // named in the header
  await expect(
    page
      .getByRole('main')
      .getByText(/Bac à sable$/)
      .first(),
  ).toBeVisible();
  // none of the template's sections under it
  await expect(page.getByRole('button', { name: 'Carte', exact: true })).toHaveCount(0);
  await accessible(page);
});

// a model installed from the microphone itself, then a real browser's sound turned into words (D193)
test('dictates a message, once a model is installed, accessibly', async () => {
  await page.getByRole('button', { name: 'Dicter', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Dicter vos messages' })).toBeVisible();
  await accessible(page);
  await dialog.getByRole('button', { name: 'Installer' }).click();
  await expect(dialog.getByText('Utilisé')).toBeVisible();
  await dialog.getByRole('button', { name: 'Dicter', exact: true }).click();
  const box = page.getByRole('textbox', { name: 'Ce que vous voulez' });
  await expect(box).toHaveValue(/parakeet auto \d+/, { timeout: 20_000 });
  await expect(page.locator('[data-voice="on"] canvas').first()).toBeAttached();
  await page.getByRole('button', { name: 'Arrêter la dictée' }).click();
  await expect(page.getByRole('button', { name: 'Dicter', exact: true })).toBeVisible();
  // the words stay, to be read and changed
  await expect(box).toHaveValue(/parakeet auto \d+/);
  await expect(box).toBeEditable();
  await accessible(page);
  await box.fill('');
});

// a note on a line of the review, sent as a follow-up (D150), then the applied files committed (D148)
test('writes a note on the diff with the keyboard, applies, then commits only that', async () => {
  test.setTimeout(3 * 60_000);
  const root = path.join(process.env.E2E_PLATFORM_STATE!, 'clients', 'bac-a-sable');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  // this folder's own identity, so nothing depends on the computer's
  git('config', 'user.name', 'E2E');
  git('config', 'user.email', 'e2e@example.com');
  fs.writeFileSync(path.join(root, 'mine.txt'), 'staged by the person\n');
  git('add', 'mine.txt');

  const main = page.getByRole('main').last();
  await main.getByLabel('Ce que vous voulez').fill('write into notes.txt');
  await main.getByRole('button', { name: 'Lancer' }).click();
  await main.getByRole('button', { name: 'Relire les changements' }).click({ timeout: 60_000 });
  const review = page.getByRole('region', { name: 'Changements proposés' });
  await review.getByRole('button', { name: 'notes.txt', exact: true }).click();
  const line = review.getByRole('button', { name: /from the AI/ }).first();
  await line.focus();
  await page.keyboard.press('Enter');
  await review.getByLabel('Note sur ces lignes').fill('dis-le en français');
  await page.keyboard.press('Enter');
  await expect(review.getByText('dis-le en français')).toBeVisible();
  await accessible(page);
  await review.getByRole('button', { name: 'Envoyer les notes' }).click();
  // the follow-up is done, and its message shows the file and the note
  await expect(main.getByText('dis-le en français').first()).toBeVisible();
  await main.getByRole('button', { name: 'Relire les changements' }).last().click({ timeout: 60_000 });

  await review.getByRole('button', { name: /^Appliquer \(\d+\)/ }).click();
  await main.getByRole('button', { name: 'Commiter', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Commiter les fichiers appliqués' });
  await dialog.getByLabel('Message').fill('Ajoute les notes');
  await accessible(page);
  await dialog.getByRole('button', { name: 'Commiter', exact: true }).click();
  await expect(main.getByText(/^Commité : [0-9a-f]+ sur /)).toBeVisible({ timeout: 30_000 });
  expect(git('log', '-1', '--format=%s').trim()).toBe('Ajoute les notes');
  const committed = git('show', '--name-only', '--format=', 'HEAD').split('\n');
  expect(committed).toContain('notes.txt');
  expect(committed).not.toContain('mine.txt');
  // what the person had staged still is
  expect(git('diff', '--cached', '--name-only').trim()).toBe('mine.txt');

  // the cards and the message box have the same edges, in a wide window and a narrow one (D192)
  for (const size of [
    { width: 1600, height: 900 },
    { width: 900, height: 500 },
    { width: 640, height: 700 },
  ]) {
    await page.setViewportSize(size);
    await expect
      .poll(() =>
        main.evaluate((m) => {
          const edges = (e: Element) =>
            [e.getBoundingClientRect().left, e.getBoundingClientRect().right].map(Math.round);
          const card = Array.from(m.querySelector('[role=log]')!.children).at(-1)!;
          return JSON.stringify(edges(card)) === JSON.stringify(edges(m.querySelector('form:has(textarea)')!));
        }),
      )
      .toBe(true);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
});

test('reads well in dark mode and in Arabic', async () => {
  test.setTimeout(3 * 60_000);
  await page.evaluate(() => {
    localStorage.setItem('fk-platform-theme', 'dark');
    localStorage.setItem('fk-platform-locale', 'ar');
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveClass(/dark/);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe('rgb(25, 25, 25)');
  await expect(page.getByRole('heading', { name: 'المشاريع', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'atlas-cafe' })).toBeVisible();
  await accessible(page);
  await page.getByRole('link', { name: 'atlas-cafe' }).first().click();
  await expect(page.getByText('منشئ الصفحات')).toBeVisible({ timeout: 120_000 });
  await accessible(page);
  await page
    .getByRole('complementary', { name: 'FrescoKit' })
    .getByRole('button', { name: 'الوحدات', exact: true })
    .click();
  await expect(page.getByText('test-drives · v1.0.0')).toBeVisible();
  await accessible(page);
  // the choice of a new project and the form from scratch, in Arabic (D126)
  await page.goto('/new');
  await expect(page.getByRole('heading', { name: 'مشروع جديد', level: 1 })).toBeVisible();
  await accessible(page);
  await page.goto('/new/scratch');
  await expect(page.getByLabel('اسم المشروع')).toBeVisible();
  await accessible(page);
  await page.evaluate(() => {
    localStorage.setItem('fk-platform-theme', 'light');
    localStorage.setItem('fk-platform-locale', 'fr');
  });
});
