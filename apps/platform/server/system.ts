/*
 * What this computer has for Craeftware (D111): the tools projects need (Node.js 22+ with npm, git),
 * the ones some need (Java 25+ for Spring Boot), and the optional AIs. Shown in Settings → This
 * computer, and on the dashboard when something needed is missing, with how to install it.
 */
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';

export type Tool = {
  name: 'node' | 'npm' | 'git' | 'java' | 'claude' | 'codex';
  /** The version found, or null when it is not installed (or not on PATH). */
  version: string | null;
  need: 'required' | 'spring' | 'optional';
  /** Whether the version found is recent enough. */
  ok: boolean;
};

const win = process.platform === 'win32';

/** A command's version line: what it prints for --version. */
function versionOf(cmd: string, args: string[]): string | null {
  // on Windows npm, claude and codex are .cmd shims, which need a shell: one fixed command line (never user text)
  const opts = { encoding: 'utf8' as const, windowsHide: true, timeout: 15_000 };
  const r = win ? spawnSync(`${cmd} ${args.join(' ')}`, { ...opts, shell: true }) : spawnSync(cmd, args, opts);
  if (r.status !== 0 && !r.stdout && !r.stderr) return null;
  if (r.error) return null;
  const text = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  if (/not recognized|not found|no such file/i.test(text) && r.status !== 0) return null;
  return /(\d+\.\d+(?:\.\d+)?)/.exec(text)?.[1] ?? null;
}

/**
 * The Java a Spring Boot project runs with (D194): JAVA_HOME's when it is set, else the one on PATH, as the
 * project itself picks it (core-spring/spring.ts). A JAVA_HOME with no Java in it is no Java, whatever PATH has.
 */
export function javaVersion(env: NodeJS.ProcessEnv = process.env): string | null {
  const java = env.JAVA_HOME ? path.join(env.JAVA_HOME, 'bin', 'java') : 'java';
  const r = spawnSync(java, ['-version'], { encoding: 'utf8', windowsHide: true, timeout: 15_000, env });
  // a first release says "25" alone, without a dot
  return /version "(\d+(?:\.\d+)*)/.exec(`${r.stderr ?? ''}\n${r.stdout ?? ''}`)?.[1] ?? null;
}

const major = (v: string | null) => (v ? Number(v.split('.')[0]) : 0);

let cache: { at: number; tools: Tool[] } | null = null;

export function systemTools(refresh = false): Tool[] {
  if (refresh) refreshPath();
  if (!refresh && cache && Date.now() - cache.at < 30_000) return cache.tools;
  const node = versionOf('node', ['--version']);
  const npm = versionOf('npm', ['--version']);
  const git = versionOf('git', ['--version']);
  const java = javaVersion();
  const claude = versionOf('claude', ['--version']);
  const codex = versionOf('codex', ['--version']);
  const tools: Tool[] = [
    { name: 'node', version: node, need: 'required', ok: major(node) >= 22 },
    { name: 'npm', version: npm, need: 'required', ok: !!npm },
    { name: 'git', version: git, need: 'required', ok: !!git },
    { name: 'java', version: java, need: 'spring', ok: major(java) >= 25 },
    { name: 'claude', version: claude, need: 'optional', ok: !!claude },
    { name: 'codex', version: codex, need: 'optional', ok: !!codex },
  ];
  cache = { at: Date.now(), tools };
  return tools;
}

/**
 * The PATH Windows has now (D114): a tool installed while Craeftware runs (by the onboarding, or by
 * hand) is on the new PATH, which this process did not inherit. The machine's and the user's entries,
 * then whatever this process had besides (the app's own).
 */
export function refreshPath() {
  if (!win) return;
  const r = spawnSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      "[Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')",
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 15_000 },
  );
  if (r.status !== 0 || !r.stdout?.trim()) return;
  const seen = new Set<string>();
  const parts = [...r.stdout.trim().split(';'), ...(process.env.PATH ?? '').split(';')].filter((d) => {
    const key = d.trim().toLowerCase().replace(/\\$/, '');
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  process.env.PATH = parts.join(';');
  cache = null;
}

/**
 * How the onboarding installs a tool on Windows (D114): fixed commands, never text from the request.
 * winget for Node.js (with npm), git and Java, which shows Windows' own permission prompt when the
 * installer needs one; npm for the AI command lines. Null where there is no install here.
 */
export function installCommand(tool: string, installed: boolean): string | null {
  // the AI command lines install with npm anywhere (D116); the rest only with winget, on Windows
  if (tool === 'claude') return 'npm install -g @anthropic-ai/claude-code';
  if (tool === 'codex') return 'npm install -g @openai/codex';
  if (!win) return null;
  const winget = (id: string, upgrade = installed) =>
    `winget ${upgrade ? 'upgrade' : 'install'} --id ${id} --exact --source winget --silent --accept-package-agreements --accept-source-agreements --disable-interactivity`;
  switch (tool) {
    case 'node':
    case 'npm':
      return winget('OpenJS.NodeJS.LTS');
    case 'git':
      return winget('Git.Git');
    case 'java':
      // each Java version is a package of its own: an older one is not upgraded, 25 is installed beside it
      return winget('EclipseAdoptium.Temurin.25.JDK', false);
    case 'claude':
      return 'npm install -g @anthropic-ai/claude-code';
    case 'codex':
      return 'npm install -g @openai/codex';
    default:
      return null;
  }
}

/** Whether winget is here (Windows 10 1809+ and 11 have it through the App Installer). */
export const hasWinget = () => win && versionOf('winget', ['--version']) !== null;

/**
 * The system's own folder picker, opened by the platform's server (D114): it runs on the person's
 * computer, so the browser version can browse too (the desktop app uses its own). The title goes
 * through the environment, never into the command. Null when cancelled; undefined when there is none.
 */
export function pickFolderHere(title: string, start?: string): Promise<string | null | undefined> {
  const env = { ...process.env, FK_PICK_TITLE: title.slice(0, 120), FK_PICK_START: start ?? '' };
  const run = (cmd: string, args: string[]) =>
    new Promise<string | null | undefined>((resolve) => {
      const child = spawn(cmd, args, { env, windowsHide: true });
      let out = '';
      child.stdout.setEncoding('utf8').on('data', (d) => (out += d));
      child.on('error', () => resolve(undefined));
      child.on('close', (code) => resolve(code === 0 && out.trim() ? out.trim() : null));
    });
  if (win)
    return run('powershell', [
      '-NoProfile',
      '-STA',
      '-Command',
      [
        'Add-Type -AssemblyName System.Windows.Forms',
        // an owner on top, so the dialog opens in front of the browser
        '$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false }',
        '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false',
        '$start = if ($env:FK_PICK_START -and (Test-Path -LiteralPath $env:FK_PICK_START)) { $env:FK_PICK_START } else { "" }',
        // the window of File Explorer, whose button is "Select Folder": .NET Framework has it for files alone, and
        // this one option makes it choose folders
        'try {',
        '$d = New-Object System.Windows.Forms.OpenFileDialog -Property @{ Title = $env:FK_PICK_TITLE; InitialDirectory = $start; CheckFileExists = $false; AddExtension = $false }',
        '$any = [Reflection.BindingFlags]"Instance,Public,NonPublic"',
        '$of = [System.Windows.Forms.FileDialog]',
        '$native = $of.Assembly.GetType("System.Windows.Forms.FileDialogNative+IFileDialog")',
        '$item = $of.Assembly.GetType("System.Windows.Forms.FileDialogNative+IShellItem")',
        '$path = [Enum]::ToObject($of.Assembly.GetType("System.Windows.Forms.FileDialogNative+SIGDN"), [uint32]2147844096)',
        '$w = $d.GetType().GetMethod("CreateVistaDialog", $any).Invoke($d, @())',
        '[void]$of.GetMethod("OnBeforeVistaDialog", $any).Invoke($d, @($w))',
        '$o = [uint32]$of.GetMethod("GetOptions", $any).Invoke($d, @()) -bor 0x60',
        '$fos = $native.GetMethod("SetOptions").GetParameters()[0].ParameterType',
        '[void]$native.GetMethod("SetOptions").Invoke($w, @([Enum]::ToObject($fos, $o)))',
        '} catch { $w = $null }',
        'if ($w) {',
        'if ($native.GetMethod("Show").Invoke($w, @($owner.Handle)) -eq 0) {',
        '$r = [object[]]@($null)',
        '[void]$native.GetMethod("GetResult").Invoke($w, $r)',
        '$n = [object[]]@($path, $null)',
        '[void]$item.GetMethod("GetDisplayName").Invoke($r[0], $n)',
        '[Console]::Out.Write($n[1]) }',
        '} else {',
        '$d = New-Object System.Windows.Forms.FolderBrowserDialog -Property @{ Description = $env:FK_PICK_TITLE; SelectedPath = $start }',
        'if ($d.ShowDialog($owner) -eq "OK") { [Console]::Out.Write($d.SelectedPath) } }',
      ].join('\n'),
    ]);
  if (process.platform === 'darwin')
    return run('osascript', ['-e', 'POSIX path of (choose folder with prompt (system attribute "FK_PICK_TITLE"))']);
  return run('zenity', ['--file-selection', '--directory', `--title=${title.slice(0, 120)}`]);
}
