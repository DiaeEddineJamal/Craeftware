# Cræftware handover (2026-12-29)

**The platform is now Cræftware (D215); FrescoKit stays the name of the code.** The rename is on its own branch, `rename-craeftware`, made from `next-0.13.0`: pushed, with a pull request into `main` that carries everything since 0.9.0; not released.

This file lets a new Claude Code session, on another machine, carry on exactly where the last one stopped, with the same quality. Read it whole before doing anything. Then read `CLAUDE.md`, `docs/BRIEF.md`, `docs/ROADMAP.md` and `docs/DECISIONS.md` (D95 to D216) as `CLAUDE.md` says. **What is done and what comes next is in §0;** §5 to §8 are older and give the background.

The person you work with is **Luzi** (the repository owner). They write in English, often by voice, so messages can be long and loosely punctuated: read for intent. They test the app themselves while you work and send screenshots of what is wrong.

---

## 0. Start here (2026-12-27)

### Where the code is

| Branch              | Holds                                                                   | State                                                     |
| ------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------- |
| `main`              | 0.9.0, up to D187                                                       | pushed, **not released**: only on Luzi's word             |
| `next-0.10.0`       | the six Sinopis features and the fixes of their live test, D188 to D192 | pushed; draft pull request `DiaeEddineJamal/Craeftware#1` |
| `next-0.11.0`       | dictation, page skeletons, centred setup, D193                          | pushed                                                    |
| `next-0.12.0`       | helpers, activity, shared memory and the Java 25 check, D194 to D197    | pushed                                                    |
| `rename-craeftware` | the new name, logo and installer step, D215, on top of `next-0.13.0`    | pushed; pull request into `main`                          |
| `next-0.13.0`       | Chat, artifacts, Studio and safety, D198 to D214                        | pushed, all of it inside `rename-craeftware`              |

`git switch next-0.13.0 && npm install && npm run build`. On another machine it is there only once it was pushed: until then, `next-0.12.0`.

- **Released as 0.13.0 straight from 0.7.3 (Luzi, 2026-12-29),** before the word of the author of JSL Blackletter, still to be asked. The versions between have no release of their own. The order below is what was planned before.
- **Order of releases:** 0.9.0 first, then merge pull request 1 and release 0.10.0, then 0.11.0, 0.12.0 and 0.13.0. Each waits for Luzi's word. Two D192 fixes are for faults 0.9.0 has too (a message sent while Claude works, long questions that do not wrap): offer to bring them to `main` before releasing it.
- **Pushing needs Luzi's word each time.** Those given so far were for that push only. The Claude app's Auto-fix was on for pull request 1 in the old session; it does not follow to another machine.
- GitHub's checks on `next-0.10.0` at `8f81149` were still running on 2026-12-26: look at them first. `next-0.11.0` and `next-0.12.0` have no pull request, so no checks run on them.

### Done in 0.13.0 (2026-12-27)

The plan is `docs/PLAN-sinopis-chat.md`, the decision D198.

- **The switch** Studio, Chat, Code. **Chat:** either AI with no project, files, web, connectors, private chats, past chats, Continue in Code. **Artifacts:** beside the chat with versions, and their own section after a picture of Claude's. **A memory of its own.**
- **Office files** (D199): real Word, PDF, PowerPoint and Excel, shown and exported. Opened without a complaint in Word, Excel and PowerPoint here, made by both AIs.
- **Fixed on the way, older than this version:** once the Browser had been opened in Sinopis, the sidebar was folded again at every redraw, without end; the next page could stay hidden. `next-0.12.0` and before have it.
- **Tried for real**, with Claude Code 2.1.353 and Codex 0.179.0: documents, a page, slides, a drawing and a sheet; the memory; past chats; a private chat. Reading and writing outside a chat's folder was refused to both.
- **Fixed, older too:** the platform refused to give a picture of a conversation when its home is in a folder whose name begins with a dot, as `~/.frescokit` is: broken after a reload. In every version since D116 (2026-12-20).
- **Then tried for real (D200)**, all working: a claude.ai connector (Claude) and one of Sinopis's own (both AIs); a skill (Claude; Codex has none in a chat); Codex in a private chat; Word, Excel and PowerPoint files saved by Microsoft Office, read by both; Continue in Code on the demo's project with both, which now gives the real files; every kind of artifact, and Export saving files, in the desktop window (a debug build, not an installer).
- **Export** has HTML and Markdown for almost everything (D200).
- **An attached file opens before it is sent** (D201): `FileViewer.tsx`, `read-files.ts`. Tried with files saved by Word, Excel and PowerPoint. Word, Excel and PowerPoint files of before 2007 are not shown.
- **Safety, and work never lost** (D202): the first group of `docs/AUDIT-harness-2026-12-27.md`, an audit beside Claude, ChatGPT/Codex and T3 Code. Tried with both real AIs and in the desktop window (a debug build). **Next:** the fourth group, all of it, asked for on 2026-12-28, one step and one commit at a time, never pushed without a word: 17 with 19 (D208), then 20, 21, 24, 28, 27, 25. Installing a real update was not tried.
- **"Edit files" asks before unknown commands** (D204): `server/allowed.ts`, `workspace/Asks.tsx`.
- **Honest and steady** (D205), the second group of the audit: why a request failed and Try again (`failureIn` in `ai.ts`, `FailedCard`), `workspace/News.tsx`, files that wait or are left out, and the polish list. The AI's deletions and renames, each ticked, are D206.
- **Daily comfort** (D207), the third group: `Waiting.tsx`, `Warnings.tsx`, `asked` and Continue, Ctrl+K and Ctrl+., and in Chat: instructions, names by the AI, questions, sources, Fix.
- **Codex live** (D208): `server/codex-live.ts` turns `codex app-server` into the lines of `codex exec`; the pretend one is `test/fake-cli/codex-live.mjs`. Messages that wait: `queue` in a conversation, `Queue.tsx`.
- **The rest of group 4** (D209 to D214): `verify` in `app.ts` (checks until they pass), the tray in `lib.rs` and `Closing.tsx`, `ask_secret` and `KeepSecret.tsx`, `client-look.ts`, `Spaces.tsx` with `spaces` in `chats.ts`, `project_try` (`tryForAi`).
- **Cræftware** (D215): `Logo.tsx`, `Wordmark.tsx`, `desktop/splash`, `desktop/icon.svg`, `desktop/src-tauri/nsis/hooks.nsh`. Before a release, write to the author of JSL Blackletter (Jeffrey S. Lee, in the font's own text file) for their word on a commercial app. The text is in Texturina (D216): `apps/platform/src/fonts.css`.
- **The layout of Claude's desktop app** (D203): `WindowBar.tsx`, `workspace/SidePanel.tsx`, `SideChat.tsx`, and `decorations(false)` in `desktop/src-tauri/src/lib.rs`.
- **Left for a second version:** Spaces, research, writing styles, office files with charts in Excel, editors for slides, sheets and whiteboards. No plan yet.

### Done in 0.12.0 (2026-12-26 and 27)

The plan `docs/PLAN-sinopis-activity.md` is built whole. Each batch was shown in the demo before the next.

- **D194:** the setup and Settings ask for Java 25, and look at `JAVA_HOME` before PATH, as the projects do.
- **D195, batch A:** a card for the helpers an AI starts, the Tasks panel, a command's whole output.
- **D196, batch B:** a project's start page is its activity; the same is a tab in a conversation. "Instructions & memory" is there now.
- **D197, batch C:** a memory for every project, where an AI only proposes; instructions for everyone in the project's `AGENTS.md`; Claude Code's own notes, to read.
- **Tried for real**, with Claude Code 2.1.353 and Codex 0.179.0 on a small sample project: helpers of both, one or several at once; `AGENTS.md` read by both; both proposing a note for every project.
- **Checks:** types, lint, format and build passed. The full suite had 1,531 passed and 16 failed: 6 from a test's outdated answer, corrected, and 10 from the load of a slow computer. All 16 passed when run again; the whole suite was not run again in one go. All 31 end-to-end tests passed.

### Next

Nothing else is planned for 0.12.0. What waits is Luzi's: their test of it, then the releases, in order.

- **Not tried for real:** stopping a helper, one left in the background, a workflow (ultracode), the `AGENTS.md` line in a client project after an upgrade.
- **The CLI is 0.9.0**, with its note in `packages/cli/UPGRADE.md`: client projects made before are offered the `@AGENTS.md` line of `CLAUDE.md`. The upgrades view and `frescokit upgrade` show the CLI's own notes too, before the engine packages'.
- **Known and left** (from §7, still true): signing in again after a session ends while editing loses what was not saved in the back office; two filters on Submissions have a name that does not match their text; the Privacy tabs run past a phone's width in French; platform pages nest one `main` in another; an upgrade's `npm install` has no Stop. The code for each was read on 2026-12-26 and nothing was changed.
- **A native reader** for the new French and Arabic texts.

### Working on a slow Windows computer

- The Spring Boot tests need `JAVA_HOME` on a JDK 25. With an older one there they fail instead of being skipped.
- The whole suite takes about 30 minutes, and its git-heavy files (`pull-*`, `again`, `plan-audit`) run out of time beside the others. Run those with `--maxWorkers=2`, alone, before looking for a bug.
- The end-to-end tests use port 4302, as the demo does. Beside a running demo, set `E2E_PORT`, `E2E_PLATFORM_PORT`, `E2E_STATE` and `E2E_PLATFORM_STATE` to others.
- "Repository not found" from GitHub means the active `gh` account cannot see it: the repository is on the personal account (§1).

### Agreed with Luzi, not to reopen

- **Dictation:** no rainbow colours; words are never sent by themselves; ratings come from published benchmarks, never from measuring on one computer; ask before downloading a model, and clean it up after a test.
- **Skeletons** in FrescoKit and Sinopis only, and for whole pages; the round loader stays in small places. Client back offices are as they were.
- **One column** for the conversation and the message box: their edges line up at every width.
- Helpers show whenever an AI uses them, not only in its "ultra" mode.
- An AI never writes in the memory of every project by itself: it proposes, the person decides.
- Claude Code's own memory files are shown and never changed.
- Sinopis keeps its name for now.

### Left from 0.11.0

- Not tried: Nemotron, Whisper and Moonshine for real, French and Arabic speech, the microphone's permission in the desktop window.
- Cohere Transcribe 2 Nano joins once `sherpa-onnx-node` passes 2.0.4: everything needed is in `docs/SPEECH.md`.

### What does not travel with git

- **The demo** Luzi tests on (`~/.frescokit-demo`): its conversations, sign-in, Parakeet and connected projects stay on the old machine. To make a new one, save this as `~/.frescokit-demo/demo.mjs`, correct the repository's path, and run it with node after a build. It listens on port 4302; open `http://localhost:4302/?token=…` with the content of its `token` file. Never keep it in a temporary folder: one was emptied on 2026-12-25.

```js
// The demo Luzi tests on: the built platform with the real Claude Code and Codex, its state kept in this folder.
// Kept outside Temp: a clean-up emptied it there on 2026-12-25. Run: node C:/Users/Luziv/.frescokit-demo/demo.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const state = import.meta.dirname;
const repo = 'C:/Users/Luziv/frescokit/apps/platform/dist';
const from = (f) => import(pathToFileURL(path.join(repo, f)).href);
const { createPlatform } = await from('server/app.js');
const { createHome } = await from('server/home.js');
const { closeAllRuns } = await from('server/runner.js');
const tokenFile = path.join(state, 'token');
if (!fs.existsSync(tokenFile)) fs.writeFileSync(tokenFile, crypto.randomBytes(24).toString('base64url'));
const home = createHome(path.join(state, 'home'));
home.update((d) => {
  d.projectsDir = path.join(state, 'clients');
  d.setupDone ??= new Date().toISOString();
});
createPlatform({
  home,
  token: fs.readFileSync(tokenFile, 'utf8').trim(),
  uiDir: path.join(repo, 'ui'),
  libraryDir: path.join(state, 'library'),
}).listen(4302, '127.0.0.1', () => console.log('demo on http://localhost:4302'));
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => void closeAllRuns().finally(() => process.exit(0)));
```

- **Luzi's instructions for every project** (`~/.claude/CLAUDE.md`). If the new machine has none, offer to create it with this:

#### How to work with me, in every project

These are defaults. A project's own CLAUDE.md, AGENTS.md or saved memory wins where it says something different.

##### Starting

- On a big task, give a plan of a few lines and start at once. Stop to ask only when a decision is expensive to undo.
- Do what was asked. List other worthwhile work at the end and leave it alone.
- When I give several sources (drawings, screenshots, a brief), say what doesn't match between them.

##### Testing

- Run the tests for what changed, once. Run the full suite once at the end.
- Don't benchmark, compare old and new, or re-run passing tests unless I ask or the task is about performance.
- For risky work (migrations, releases, hard-to-reproduce bugs), check as much as needed.
- For performance work, measure first and fix the biggest cause. Keep a change only if it is clearly faster and the tests still pass, and show the times before and after.

##### Work people will see

- Get it working end to end, look at real screenshots or renders, and fix the weakest parts. Do two rounds at most, then show me and say what is still weak or unverified.
- If I ask for a quick draft, skip the second round.

##### Git

- Commit finished, tested work in small commits. Ask before pushing.
- Ask before deleting my files, publishing or releasing.

##### Long tasks and other agents

- Send a one or two sentence update when starting a major part, changing the plan or launching something slow.
- Think independently. Weigh what other agents say on its merits; don't just obey or defer to them. Their agreement is never my approval.

##### This PC

- Before a test that moves the mouse, presses keys or covers the screen, check for a running game or full-screen app and ask me first. Never capture anything outside the app under test.
- Render, capture and time graphics on the NVIDIA RTX GPU, not the integrated AMD one, and confirm which one was used.

### Background, still true

- **GitHub in Sinopis** was approved by Luzi in three steps, all done: the pull request (D179), following it (D183), then merging, cleaning up and starting from an issue or a pull request (D185). Sinopis pushes, merges and deletes a branch only when the person clicks, never by itself.
- **Checked on 2026-12-25:** types, lint, format, every test and the 30 end-to-end ones, on this computer and on GitHub.
- **Speed and the project's tools (D184), 2026-12-24:** Luzi found Codex slow, costly and unable to pull. Both AIs now have `project_pull` and `project_run`, and connectors load only when a request needs them. Tried with the real Codex and Claude Code on a copy of Luzi's project: a pull took 3 model calls and 45,000 tokens (16 and 709,000 before), a first run 3 calls and 60 s, packages installed included (69 calls and 522 s). To measure again: `~/.codex/sessions` has the time and the tokens of every call.
- **Tests on a busy computer:** with another project's programs running, the git-heavy files (`pull-merge`, `pull-request`, `pull-route`) go past their time limits when the whole suite runs at once. Run them alone, with `--maxWorkers=2`, before looking for a bug.
- **Tried for real on 2026-12-25 (D187):** on the private repository `DiaeEddineJamal/sinopis-test`, made for it and safe to delete: importing it by its link, starting from an issue, creating and updating a pull request, a failing check fixed, a clash solved, three merges, branches deleted, the project brought up to date. On Luzi's own project only reading: a merge into its `main` puts the site online.
- **Not tried for real:** a repository with branch rules or a merge queue, Codex's connector sign-in, connector sign-in outside Windows.
- **The name:** Luzi wants a better one than Sinopis, and keeps it for now. Officina, Opificio and Intonaco were free on 2026-12-24; Maestro, Ensemble and Bottega are tools that run Claude Code.

---

## 1. First steps on the new machine

1. **Get the code.** Clone, then `git switch next-0.12.0` (§0 says what each branch holds).
2. **Tools.** Node 22+ (the old machine ran Node 24 and npm 11), git, a JDK 25+ for the Spring Boot tests (the old machine had Temurin 25), Rust stable with the MSVC toolchain for the desktop app, Microsoft Edge (Playwright uses `channel: msedge` locally). No Docker is needed locally (CI builds the Docker images).
3. **AI CLIs, signed in with Luzi's subscriptions.** Claude Code (`npm install -g @anthropic-ai/claude-code`) and Codex (`npm install -g @openai/codex`). On the old machine an interrupted npm update had left Codex without its `codex` command; if `codex --version` fails, reinstall it.
4. **Install and verify:** `npm install`, then `npm run build`, `npm run check`, `npm run format:check`, `npm run e2e`. What passed and what did not is in §5.
5. **Secrets that do not travel with git:**
   - The Tauri updater signing key lives at `%USERPROFILE%\.tauri\frescokit-updater.key` (no password). Copy it by hand from the old machine if releases will be built locally. Never commit it, never paste it anywhere. CI uses the `TAURI_SIGNING_PRIVATE_KEY` GitHub secret instead (whether Luzi has added it is not known; without it CI builds without updater files).
   - GitHub: the repository is `DiaeEddineJamal/Craeftware` (private), on Luzi's **personal** account `DiaeEddineJamal`, not their work account. `gh auth login` with the personal account.
6. **Memory.** The old machine kept Claude memory files outside the repo; they do not travel. Everything in them that matters is in §2 and §6 below. If you keep memory on the new machine, start it from those sections.
7. **Reference repos (read-only):** the Legacy repositories were cloned at `C:\Users\Luziv\reference\` on the old machine. They are only needed for importer work (D89 to D94); never edit, commit or push there.

---

## 2. How Luzi wants you to work (rules and preferences)

These come from `CLAUDE.md`, `docs/BRIEF.md` and Luzi's standing instructions. Follow them exactly.

### Planning and decisions

- `docs/BRIEF.md` is the source of truth. Anything marked **Decided** there is not reopened without asking Luzi.
- For a new phase or a large feature: show a short plan (files, packages, order) and wait for an OK. Large plans go in `docs/PLAN-*.md` with questions and a recommended answer for each (see `docs/PLAN-harness.md`).
- When the brief is unclear or contradicts itself, ask; never guess on architecture.
- Build the simplest thing that works; nothing goes into FrescoKit until two real client projects need it. Mark deliberate deferrals with `// TODO(frescokit): …`.
- Every decision goes in `docs/DECISIONS.md` (what, why, alternatives, who decided). Decisions you take yourself say "Decided by: Claude … open to review". Keep `docs/ARCHITECTURE.md` and `docs/ROADMAP.md` current (both are behind: see §7).

### Permissions

- **Never push, publish a package or delete anything without asking first.**
- Luzi has at times given a standing "autonomous mode": when a phase's checks all pass, push, confirm CI is green, then start the next phase taking the recommended answers (recorded in DECISIONS as "Luzi (delegated…)"). Even then: no deletions and no package publishing without asking. **Current state:** Luzi asked for the push of 2026-12-22. That was for that push only. Do not release v0.9.0 until Luzi says so.
- **While subagents or a workflow run, check on them every 10 minutes and report progress to Luzi unasked** (standing rule, 2026-12-22). Luzi also finds long waits very costly: group the tests, keep heavy runs apart, and deliver as early as possible.

### Commits

- Small, reviewable commits. Before each commit, test what it changed; **the full `npm run check`** (typecheck + lint + tests) **runs once per batch**, before Luzi tests it or anything is pushed (D168). Also run `npm run format:check` (CI runs it, `check` does not) and, before a batch is committed, `npm run build` then `npm run e2e`.
- Judge success by the captured exit code, never through a pipe: `npm run check > log 2>&1; c=$?`.
- Message style: `feat(forge): …`, `fix(desktop): … (D113)`, the decision numbers in parentheses, a short bullet body, and the line `Co-Authored-By: Claude <model> <noreply@anthropic.com>` at the end.

### Releases (desktop app)

- Every release carries an organised changelog section in `desktop/CHANGELOG.md` (`## <version>` with `### Added`, `### Changed`, `### Fixed`), written in plain language for colleagues who install the app, **no emojis**. The release workflow fails without that section.
- Bump the version in `desktop/package.json` and `desktop/src-tauri/Cargo.toml` (and the `frescokit` entry of `Cargo.lock`); `tauri.conf.json` reads it from `package.json`.
- Tag `v<version>` and push the tag: `.github/workflows/desktop.yml` builds the Windows installer, creates a draft release, runs `desktop/scripts/smoke.mjs` on the real installer, and publishes only if the smoke test passes (D113).
- Watch CI after pushing (`gh run watch <id> --repo DiaeEddineJamal/Craeftware --exit-status` with the personal account's token).

### Product rules

- **Core vs custom (BRIEF §2.2):** a generated client project has `core/` (FrescoKit's) and `custom/` (the client's). Never edit `core/` in a generated project; quirks go in hooks in `custom/`. Exception decided in D116: inside Sinopis, the AI may edit `core/`, with a warning in review, and core files are not ticked by default.
- **Languages (BRIEF §5):** French, English and Arabic from day one, Arabic right to left. Every user-facing string goes through a message catalogue (`apps/platform/src/i18n/messages.ts` for the platform: each key has `fr`, `en`, `ar`). Never hard-code a user-facing string.
- **CSS:** logical properties only (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`), never left/right. ESLint bans physical-direction classes. Mirror directional icons with `rtl:-scale-x-100`.
- **Look (BRIEF §4, D95):** a Linear/Vercel dashboard feel. One neutral grey scale (no warm cast: Luzi rejected the brownish greys), **one** accent (terracotta `#b4532a` on the platform, the client's colour in the back office), **one** font (Geist; Geist Mono only for versions, paths, shortcuts, code). Tailwind. Dark mode from day one (page `#191919`). Restyle every library component with our tokens; nothing may look like default shadcn.
- **Icons:** Phosphor (`@phosphor-icons/react`) only. Never Lucide (ESLint bans it). When copying a component that uses Lucide, swap every icon for its Phosphor equivalent.
- **Motion (BRIEF §4.3, Emil Kowalski):** rare and fast, under 300 ms; nothing triggered from the keyboard is animated; tooltips wait before opening, then the next ones open instantly; delight only for rare moments (AI working, a project generating, entering a project); respect `prefers-reduced-motion` everywhere.
- **Libraries (BRIEF §4.5, D34, D99):** ReUI as the base, beUI for motion and AI/agent components, libraries.dev only for AI moments, the 8 listed free Bencho blocks, Beautiful UI patterns for canvas and diffs, Rare UI (allowed since D99, keep its notice in each copied file and its credit in Settings → About). Fallbacks: cmdk, react-resizable-panels, react-arborist, Monaco, Radix. **Free tiers only**: check each component installs without a Pro key, record its licence in DECISIONS. coss ui is not used; transitions.dev is a timing reference only. **GMP is AGPL-3.0: feature ideas only, never its code.**
- **Desktop app:** Tauri 2 and Rust, **never Electron** (do not suggest it). It shows exactly the web platform's screens; fast and light.
- **"Clean"**: when Luzi says "clean", remove build output and caches (`dist/`, `*.tsbuildinfo`, Vite/Vitest caches, Playwright results, `desktop/src-tauri/target`, `desktop/build/runtime`, scratch server state), keep `node_modules` and anything not regenerable (`~/.frescokit` projects and conversations), list anything ambiguous first, and report the space freed.

---

## 3. The methodology that produced the current quality

This is how the last sessions worked. Keep doing it.

1. **Read before changing.** Read the files you will touch and the decision entries that govern them. Use parallel readers (subagents or a workflow) for wide surveys; read the exact lines yourself before editing.
2. **Check facts against the real tools, not memory.** Examples from the last sessions:
   - CLI flags were read from `claude --help` and `codex exec --help`, and behaviour measured with real runs (`echo "how are you" | claude -p --output-format stream-json --verbose … > run.jsonl` and parse the `usage` of the last assistant message). That is how the context was cut from 50.5K to 15.5K, and how loading all claude.ai connectors was measured at 618K tokens without tool search versus 38K with it.
   - Fast mode: Claude Code takes `--settings` with `{"fastMode":true}`; the result event's `fast_mode_state` stayed `off` on Luzi's account (Fast needs usage credits), so the app never claims Fast is on. Codex takes `-c service_tier=priority` (verified with a real run).
   - Links were checked with `curl -A "Mozilla/5.0" -o /dev/null -w "%{http_code} %{redirect_url}"`.
   - `claude mcp list` was run to see the shape of its output before parsing it.
3. **Edit precisely.** Changes were made with the Edit tool, or with small Node scripts that replace an exact string and throw if it is not found (`if (!s.includes(a)) throw new Error(a)`), so a stale match fails loudly instead of editing the wrong place. After every edit: `npx prettier --write <files>`, then `npx tsc -p apps/platform --noEmit` (UI), `npx tsc -p apps/platform/server --noEmit` (server), `npx tsc -p packages/ui --noEmit`, `npx eslint <files>`, and the targeted tests (`npx vitest run <file>`).
4. **Test what you build.** Add a test for each behaviour (server parsers, command-line flags through the fake CLIs in `apps/platform/test/fake-cli/`, UI rendering with Testing Library). The tests caught a real bug in the last session: the picker's Fast and permission reached the server but were dropped before the command line, and JSON quotes did not survive the Windows shell.
5. **See it in the app.** Build (`npm run build`), start the test platform with the real CLIs, and look at it in the browser:
   ```
   E2E_REAL_AI=1 E2E_PLATFORM_STATE=<a scratch folder> node e2e/platform-serve.mjs
   ```
   It serves the built platform on `http://localhost:4302`, writes a token to `<state>/token`, and uses the real Claude Code and Codex because of `E2E_REAL_AI`. **It deletes the whole `E2E_PLATFORM_STATE` folder each time it starts**, so point it only at a dedicated throwaway folder. Onboarding is marked done and projects are created in `<state>/clients`. Sign in by opening `http://localhost:4302/?token=<token>`. Create a project through the API: `POST /api/projects/new` with `Authorization: Bearer <token>` and a body `{ site, install: false }` (`site` must pass `checkSiteOptions`; leaving `install` out runs a slow `npm install`). It answers `{ job, folder }`: read the project id from the job's result on `GET /api/jobs/<job>/events`, or from `GET /api/projects`, then open `/atelier/<projectId>`. (The last session used `install` left on, with `site: { name, locales: ["fr","en","ar"], defaultLocale: "fr", modules: ["news","contact"], brand: { primary: "#b4532a" }, privacy: { address, email } }`, then polled `GET /api/projects` until `installed` was true.) Take screenshots, simulate drops with `DataTransfer` in the page, send a real message, and check what the reply looks like. Without `E2E_REAL_AI` the fake CLIs are used (that is what `npm run e2e` does).
6. **Full gate, then commit.** `npm run build`, `npm run check`, `npm run format:check`, `npm run e2e`; record the decision in `docs/DECISIONS.md` and the user-facing change in `desktop/CHANGELOG.md` (the unreleased `## 0.9.0` section); commit locally.
7. **Be honest in reports.** Say what was verified and what was not (for example: Vercel's MCP is documented for OAuth sign-in, so its token field was offered but not verified with a real account). Never claim a check passed without its output.
8. **Messages arriving mid-task.** Luzi often sends new requests while you work. Note them, finish the step you are on, then do them in order; say in one line what you are on.

Known test quirk: `apps/platform/src/workspace/DiffView.test.tsx` ("can go away even where scrolling returns a Promise") loads the code highlighter on first use and can be slow under a full parallel run; it has a 90-second limit now. The e2e accessibility checks (axe) fail on colour contrast below 4.5:1, so any grey change must keep subtle text at or above that (the light theme's subtle text is `#6e6e6e` for that reason).

---

## 4. Where things are

### Repository

- npm workspaces: `packages/*`, `apps/*`, `examples/*`, `desktop`.
- `packages/schema` (content model, module specs), `packages/api` (Express engine, `createApi`), `packages/admin` (the back office, React 19 + Vite + Tailwind 4), `packages/cli` (`frescokit create/check/upgrade/generate/import…`, templates in `templates/`), `packages/ui` (shared UI for admin and platform: `src/motion` beUI, `src/agents` beUI agent components, `src/reui` ReUI, `src/rare` Rare UI, `src/theme`, `src/lib`), `packages/spec-tests`.
- `apps/platform`: the local platform. `server/` is Express on 127.0.0.1 (port 4400 in the browser version, 4472 in the desktop app); `src/` is the React UI.
- `examples/starter`, `desktop/` (Tauri 2; `scripts/stage.mjs`, `scripts/smoke.mjs`, `CHANGELOG.md`).
- Scripts: `build`, `typecheck`, `lint`, `format`, `format:check`, `test`, `check` (= typecheck + lint + test), `e2e`, `platform`, `desktop`, `desktop:build`.
- Tests: Vitest projects for admin, platform UI, ui, schema, platform server, cli and api; api tests use an embedded PostgreSQL 17 (UTF8 forced) unless `TEST_DATABASE_URL` is set. Playwright e2e in `e2e/` (`admin.spec.ts`, `platform.spec.ts`), two servers (`e2e/serve.mjs` on 4300, `e2e/platform-serve.mjs` on 4302).
- CI: `.github/workflows/ci.yml` (typecheck, lint, format:check, test, build, e2e, npm audit; a Docker smoke job), `.github/workflows/desktop.yml` (release on `v*` tags).
- The platform's own data lives in `~/.frescokit` (or `FRESCOKIT_HOME`): `platform.json` (projects, settings), `conversations/`, `atelier/<project>/` (instructions, memory, uploads), `connectors.json`, `limits.json`, `usage-cache.json`.

### Sinopis (the AI harness; formerly "the Atelier", then "Forge", routes still `/atelier`)

The name shown is "Sinopis" (`ai_page_title`), under the sidebar heading "Create"; clients are now called "Projects". Code still says Atelier in many identifiers; that is fine.

Server (`apps/platform/server/`):

- `ai.ts`: runs Claude Code or Codex headless in a throwaway git copy of the project; detection, the command lines (`argsFor`), the activity parser (`activity()`: lines `context`, `todos`, `tool`, `usage`, `MCP`, tool lines, text), review (`changes`), apply/discard, steering, limits (`refreshClaudeLimits`), compact (`summarize`).
- `app.ts`: the JSON API (token in an httpOnly cookie or `Authorization: Bearer`). The conversation route `POST /api/projects/:id/conversations/:cid/turns` validates choices (`checkedChoice`), skills and connectors, handles @mentions and HANDOFF steps (at most 5 per message), runs `ai.run`, and stores the turn. Other routes: `/steer`, `/compact`, `/apply`, `/discard`, `/ai/models`, `/ai/limits`, `POST /ai/limits/claude`, `/usage`, `/connectors`, `/connectors/found`, `/atelier/*` (context, instructions, memory, uploads, images), terminals, previews, browser bridge, `/projects/:id/database`, `/system/*` installers.
- `harness.ts`: model lists (Claude aliases `fable`, `opus`, `sonnet`, `haiku`; Codex models from `~/.codex/models_cache.json`), `PERMISSIONS` (`read`, `edit`, `auto`, `full`), `checkedChoice`, skills, `HANDOFF_RULE`.
- `conversations.ts`, `memory.ts` (instructions, memory notes, uploads), `connectors.ts` (FrescoKit-saved MCP servers; `claudeMcp`, `codexMcp`), `connectors-found.ts` (`claude mcp list` and Codex's `config.toml`), `usage.ts` (cost and tokens from the CLIs' session logs), `bridge.ts` + `browser-mcp.ts` (the `atelier-browser` MCP server: `browser_open`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_press`, `browser_scroll`, `browser_navigate`, `browser_back`, `ask_person`, `approve`), `previews.ts` (proxy and overlay for the integrated browser), `terminals.ts`, `runner.ts`, `home.ts`, `system.ts`, `projects.ts`.

Claude Code command line, as built today: `-p --input-format stream-json --output-format stream-json --verbose --permission-mode <plan|acceptEdits|auto|bypassPermissions> [--settings <fast-mode file>] --tools Read,Edit,Write,Glob,Grep,TodoWrite,Task[,WebSearch,WebFetch][,Bash][,Skill][,ToolSearch] --setting-sources <project,local | user,project,local> --allowedTools … --disallowedTools … [--model m] [--effort e] --mcp-config <file> [--strict-mcp-config] --permission-prompt-tool mcp__atelier-browser__approve`. Codex: `[--search] exec --json [-m] [-c model_reasoning_effort=] [-c service_tier=priority] [-c sandbox_workspace_write.network_access=true] <-c mcp_servers.*> [-i image] --ignore-user-config --ephemeral -c approval_policy=never [-c windows.sandbox=unelevated] --sandbox <read-only|workspace-write|danger-full-access> --skip-git-repo-check -C <copy> -`.

UI (`apps/platform/src/`):

- `workspace/AiHelper.tsx` (the Sinopis page: `AiPage`, `Session` with thread, review and composer), `workspace/Atelier.tsx` (project switcher, project tree with conversations using beUI's AI Sidebar), `workspace/Choices.tsx` (`AgentMenu`: the model picker with provider rail, models, reasoning, Standard/Fast, permissions), `workspace/ComposerMenu.tsx` (the + menu), `workspace/Attachments.tsx` (cards, drag and drop, sent files), `workspace/Asks.tsx`, `workspace/Browser.tsx` (integrated browser panel), `workspace/Terminal.tsx`, `workspace/Context.tsx` (instructions and memory dialog), `workspace/Usage.tsx` (context meter, limits rows), `workspace/Connectors.tsx` + `workspace/ConnectorCatalog.tsx`, `workspace/ProviderIcons.tsx`, `workspace/DiffView.tsx`, `workspace/BackOffice.tsx`.
- `UsageWindow.tsx` (sidebar → Usage), `Shell.tsx` (sidebar, Settings), `settings-link.ts` (`openSettingsAt(section)`), `SettingsExtras.tsx` (Updates, System with Copy/Install), `screens/NewClient.tsx` (wizard), `screens/DatabaseChoice.tsx`, `screens/Onboarding.tsx`, `screens/Workspace.tsx`.

Copied library components already in the repo (each file keeps its source and licence in its header):

- beUI agents (`packages/ui/src/agents/`): todo-list, tool-approval, tool-result, approval-card, ai-sidebar, loading-states/agent-progress, agent-code.
- beUI motion (`packages/ui/src/motion/`): animated sidebar, dropdown menu, center-morph modal (our Dialog), switch, tabs, image-generation, attachment-upload, command palette, and others.
- Rare UI (`packages/ui/src/rare/`): prompt-box, streaming-response (with our table rendering), model-picker (older), matrix-orb, rail-toc, toast, code-block, theme-selector, otp-input, password-input, and others.
- Packages: shiki (MIT) for agent code, simple-icons 16.41 (CC0) for service marks and Anthropic's mark, `@phosphor-icons/react`.

---

## 5. Done

The request being carried out, Luzi's words and answers are in `docs/PLAN-sinopis-back-office.md`. Everything below is on `main`. Details are in the decision entries, user-facing lines in `desktop/CHANGELOG.md` (unreleased `## 0.9.0`).

| What                                                                                                                                                                                             | Where        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ |
| The items of the previous handover: projects from scratch, AI history import, image viewer, browser annotations, scratch card, model picker, worktrees and parallel runs, settings, chat sidebar | D118 to D136 |
| The name **Sinopis**, work that survives a restart, questions, drafts, resumed AI sessions (fewer tokens)                                                                                        | D137 to D141 |
| Security of the API and back office                                                                                                                                                              | D142         |
| Drafts, preview, Publish, two people editing, the bin                                                                                                                                            | D143 to D147 |
| Commit button, live replies, notes on a diff, trying the AI's version, long messages, better browser for the AI, usage limits, search, `@` files, smaller daily things                           | D148 to D158 |
| Client identity in `custom/brand.json`, forgotten passwords, invitations, translations left, one Pages list, activity log, dashboard, new settings, media limit                                  | D159 to D164 |
| Nine new blocks, video heroes, templates; offered only where the site draws them                                                                                                                 | D165, D166   |
| **The Brand tab** in the platform (`apps/platform/src/workspace/brand/`, `server/identity.ts`, `preview/`)                                                                                       | D167         |

### Results actually observed on 2026-12-22

- Typecheck and ESLint: exit 0 on the final code, before formatting only. Prettier applied to the files of the last commits.
- Build: passed with the Brand tab in it.
- Brand tab: 72 of 72 tests (its screen, the wizard, the CLI's brand functions). Its server routes: 12 of 12. The real back office and the preview differ by at most 0.06 % of pixels on the sign-in page.
- Back office and schema: 159 of 159 tests on the final code.
- Platform suite at `d5a73fa` (before the Brand tab): 424 passed, 2 failed on time limits, 1 skipped; both files pass alone (57 of 57, 38 of 38).
- Packages suite (before the Brand tab): 35 failures in 8 files under load; all 8 files pass on rerun without any change (generated projects: 128 of 128 on Express, Nest and Spring Boot).
- End-to-end, back office: 16 of 16 (before the Brand tab). Platform: **11 of 13** at `8de065e` (see §6).
- **The whole suite has not passed in one run since these changes, and the end-to-end tests have not run with the Brand tab.** The old laptop was overloaded and slept on an empty battery.

---

## 6. In progress

Done on 2026-12-22 on the second machine, in local commits: the branch `wizard-install-and-list` (D169), the versions, and the final review by separate reviewers (Brand tab and installs; API and back office, D170; Sinopis, D171 and D172; design, Arabic and accessibility) with its fixes.

**The page crash was not reproduced:** 24 more rounds in Edge, light and dark, no crash dump, no memory growth. Untested idea: Edge may draw the previewed `localhost` page in the same process as Sinopis, so a crash of that page would take Sinopis down. Compare rounds with the browser panel closed and open if it comes back.

---

## 7. Left, in order

Done on 2026-12-22: build, format, `npm run check` (1,266 tests passed, 4 skipped, Spring Boot included) and the 30 end-to-end tests in Edge (one only after its accessibility check was made to wait for a fade-in). The demo was opened with a template project and one from scratch.

1. Luzi tests the demo, then what they find is fixed.
2. Push, once Luzi says so.
3. Release 0.9.0, only on Luzi's word.

Known and left: signing in again after a session ends while editing loses what was not saved in the back office; the built pages in the bin have no limit of number; two filters on Submissions have a name that does not match their text; the Privacy tabs run past a phone's width in French; platform pages nest one `main` in another; the limits of D172.

Small and known: the platform's PostgreSQL stays up after a project stops; an upgrade's `npm install` has no Stop; the Java generation test takes 21 s of its 30 s limit.

**Not verified:** a real SMTP server and mail apps, HTTPS behind a proxy, a real phone, a real client's front end, the upgrade of a real older project, the packaged desktop app and its notifications, YouTube, Vimeo and map embeds with real addresses, a real usage limit.

---

## 8. Open decisions for Luzi

- D168 (the full check once per batch, also in `CLAUDE.md`) was written on 2026-12-22 outside this session and is recorded as Luzi's decision. The push of that day went out before a full check, because Luzi wanted it at once: CI is that check.
- One video description for all languages on the site's pages: enough?
- Reordering a collection is live at once, without a draft. Keep?
- Deleting a built page from the list bins all its languages. The brand's e-mail sender and logo win over `MAIL_FROM_NAME` and `MAIL_LOGO`. Confirm both.
- After a usage limit, a request continues by itself only if one clicks for it. Trying the AI's version uses a copy of the database. Confirm both.
- A native reader for the Arabic texts.
- Rare UI's Commons Clause versus the admin bundle copied into client projects (D99).
- Phase 9 part B (deploying from the platform) waits on D82 (Luzi and the DevOps engineer).
- The installer has no code-signing certificate; the updater needs a public repository or releases repository.
- On the old machine only: a git stash, "partial review fixes for D122". It does not travel and looks superseded; look before dropping it.

**Client projects in production need** `ADMIN_URL` and a mailer, or forgotten passwords and invitations stay off. Everyone signs in once more after an upgrade.

---

## 9. Suggested skills

- `workflow-authoring` before the final review, if Luzi asks for a workflow or ultracode is on.
- `code-review` and `security-review` for the Brand tab and the branch.
- `diagnosing-bugs` for the page crash.
- `anthropic-skills:built-in-browser` before opening the demo.
- `handoff` when switching again.
