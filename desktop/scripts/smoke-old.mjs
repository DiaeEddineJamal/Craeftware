/*
 * The installer over an installation from when the app was FrescoKit (DECISIONS.md D218), as its hooks promise
 * (src-tauri/nsis/hooks.nsh): the same folder, the new program and shortcuts, nothing left of the old ones.
 * It writes where a real installation is (this user's folders and registry), so only on GitHub's machines.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32' || !process.env.GITHUB_ACTIONS) {
  console.log('Skipped: it changes the installed app of the user who runs it.');
  process.exit(0);
}
const bundle = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src-tauri/target/release/bundle/nsis');
const installer = path.join(
  bundle,
  fs.readdirSync(bundle).find((f) => f.endsWith('-setup.exe')),
);
const ps = (script) => execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim();
const APPS = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';
const dir = path.join(process.env.LOCALAPPDATA, 'FrescoKit');
const places = [
  path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
  ps("[Environment]::GetFolderPath('Desktop')"),
];
const link = (place, name) => path.join(place, `${name}.lnk`);

// what the old installer left: its program, its uninstaller, its line in the list of apps, two shortcuts
fs.mkdirSync(dir, { recursive: true });
for (const f of ['frescokit.exe', 'uninstall.exe'])
  fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', 'where.exe'), path.join(dir, f));
ps(`New-Item '${APPS}\\FrescoKit' -Force | Out-Null
Set-ItemProperty '${APPS}\\FrescoKit' UninstallString '"${path.join(dir, 'uninstall.exe')}"'
Set-ItemProperty '${APPS}\\FrescoKit' DisplayName 'FrescoKit'`);
for (const place of places)
  ps(`$s = (New-Object -ComObject WScript.Shell).CreateShortcut('${link(place, 'FrescoKit')}')
$s.TargetPath = '${path.join(dir, 'frescokit.exe')}'; $s.Save()`);

execFileSync(installer, ['/S'], { stdio: 'inherit' });

const problems = [];
const check = (good, text) => (good ? console.log(`  ok  ${text}`) : problems.push(text));
check(fs.existsSync(path.join(dir, 'craeftware.exe')), 'the new program is in the old folder');
check(!fs.existsSync(path.join(dir, 'frescokit.exe')), 'the old program is gone');
check(!fs.existsSync(path.join(process.env.LOCALAPPDATA, 'Craeftware')), 'there is no second installation');
for (const place of places) {
  check(!fs.existsSync(link(place, 'FrescoKit')), `no old shortcut in ${place}`);
  const to = ps(`(New-Object -ComObject WScript.Shell).CreateShortcut('${link(place, 'Craeftware')}').TargetPath`);
  check(to.toLowerCase() === path.join(dir, 'craeftware.exe').toLowerCase(), `the shortcut in ${place} opens it`);
}
check(ps(`Test-Path '${APPS}\\FrescoKit'`) === 'False', 'the old line has left the list of apps');
check(ps(`Test-Path '${APPS}\\Craeftware'`) === 'True', 'the new one is there');
if (problems.length) throw new Error(`Not so:\n  ${problems.join('\n  ')}`);

execFileSync(path.join(dir, 'uninstall.exe'), ['/S'], { stdio: 'inherit' });
// it goes on in a copy of itself, after this one has ended
for (let i = 0; i < 120 && fs.existsSync(path.join(dir, 'craeftware.exe')); i++)
  await new Promise((r) => setTimeout(r, 500));
if (fs.existsSync(path.join(dir, 'craeftware.exe'))) throw new Error('The uninstaller leaves the app.');
console.log('  ok  the uninstaller removes it');
