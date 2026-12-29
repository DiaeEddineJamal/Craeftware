/*
 * Forge's own settings on the page (DECISIONS.md D134): read from and saved to the platform's home
 * (server/forge-settings.ts), global values and per project an override. A change shows at once
 * (optimistic) and is put back if the server refuses it.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { toast } from '@craeftware/ui/toast';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';

export type Permission = 'read' | 'edit' | 'auto' | 'full';
export type ForgeValues = {
  cli: 'claude' | 'codex';
  claudeModel: string;
  claudeEffort: string;
  claudeSpeed: 'standard' | 'fast';
  claudeUltracode: boolean;
  codexModel: string;
  codexEffort: string;
  codexSpeed: 'standard' | 'fast';
  codexUltracode: boolean;
  permission: Permission;
  web: boolean;
  commands: boolean;
  claudePath: string;
  codexPath: string;
  claudeHome: string;
  codexHome: string;
  codexUserConfig: boolean;
  idleMinutes: number;
  maxRuns: number;
  sounds: boolean;
  wholeEnv: boolean;
  notifications: boolean;
  keepAwake: boolean;
  /** Closing the desktop app's window leaves it beside the clock (D210). */
  tray: boolean;
  /** Whether a conversation is put away once its pull request is merged and dealt with (D188, Luzi: on). */
  archiveMerged: boolean;
};
/** What only a project has (D135): its working copy, how it is set up, run and checked; '' or [] is none. */
export type ProjectCommands = {
  exclude: string[];
  setupCommand: string;
  devCommand: string;
  devUrl: string;
  checkCommand: string;
  /** The commands Claude Code may run by itself (D136): none is any command. */
  allowedCommands: string[];
};
export type ForgeEffective = ForgeValues & ProjectCommands & { connectors: string[] | null };
export type ForgeKey = keyof ForgeValues | keyof ProjectCommands | 'connectors';
export type ForgeSettings = {
  global: Partial<ForgeValues>;
  /** The project's overrides, when the settings were read for one. */
  project?: Partial<ForgeValues> & Partial<ProjectCommands> & { connectors?: string[] };
  /** The names of the project's variables for the AI (D136): never their values. */
  vars?: string[];
  /** What a project inherits: the defaults and the global values. */
  inherited: ForgeEffective;
  effective: ForgeEffective;
  defaults: ForgeValues;
  /** The programs found on PATH, and the data folders the environment gives. */
  found: { claude: string | null; codex: string | null };
  homes: { claude: string; codex: string };
  /** Limits fixed by an environment variable (tests): the setting is kept but not used. */
  fixed: { idleMinutes: boolean; maxRuns: boolean };
};

/** The defaults, while the settings load (or when the server is older than D134). */
export const FORGE_DEFAULTS: ForgeEffective = {
  cli: 'claude',
  claudeModel: '',
  claudeEffort: '',
  claudeSpeed: 'standard',
  claudeUltracode: false,
  codexModel: '',
  codexEffort: '',
  codexSpeed: 'standard',
  codexUltracode: false,
  permission: 'edit',
  web: true,
  commands: true,
  claudePath: '',
  codexPath: '',
  claudeHome: '',
  codexHome: '',
  codexUserConfig: false,
  idleMinutes: 15,
  maxRuns: 3,
  sounds: true,
  wholeEnv: false,
  notifications: false,
  keepAwake: true,
  tray: false,
  archiveMerged: true,
  exclude: [],
  setupCommand: '',
  devCommand: '',
  devUrl: '',
  checkCommand: '',
  allowedCommands: [],
  connectors: null,
};

/** A project's dev server, when its command and address are both set (D135). */
export const devOf = (e: Pick<ProjectCommands, 'devCommand' | 'devUrl'>) =>
  e.devCommand && e.devUrl ? { command: e.devCommand, url: e.devUrl } : null;

const keyOf = (projectId?: string | null) => ['forge-settings', projectId ?? null] as const;

/** Forge's settings: the global ones, or a project's (its overrides and what its conversations start with). */
export function useForgeSettings(projectId?: string | null) {
  const q = useQuery({
    queryKey: keyOf(projectId),
    queryFn: () =>
      api<ForgeSettings>(`/api/forge/settings${projectId ? `?project=${encodeURIComponent(projectId)}` : ''}`),
    staleTime: 30_000,
  });
  return { ...q, effective: { ...FORGE_DEFAULTS, ...(q.data?.effective ?? {}) } as ForgeEffective };
}

/** Keys whose change means the CLIs are looked for again (their programs, data folders). */
const FINDING = ['claudePath', 'codexPath', 'claudeHome', 'codexHome'];

/**
 * Saves values for a scope ('global' or a project's id); null takes one back to the default or to all
 * projects'. Shown at once in the cached settings; put back, with the server's reason, if refused.
 * Resolves to null once saved, or to the reason's message key.
 */
export function useSaveForgeSettings() {
  const qc = useQueryClient();
  const { t } = useI18n();
  return useCallback(
    async (
      scope: string,
      values: Partial<Record<ForgeKey, unknown>>,
      /** `optimistic: false`: a typed value (a path) waits for the server, so a refused one stays in its field. */
      o: { quiet?: boolean; optimistic?: boolean } = {},
    ): Promise<MessageKey | null> => {
      const key = keyOf(scope === 'global' ? null : scope);
      const before = qc.getQueryData<ForgeSettings>(key);
      if (before && o.optimistic !== false) {
        const own = { ...(scope === 'global' ? before.global : before.project) } as Record<string, unknown>;
        const effective = { ...before.effective } as Record<string, unknown>;
        for (const [k, v] of Object.entries(values)) {
          if (v === null) delete own[k];
          else own[k] = v;
          effective[k] =
            v ??
            (scope === 'global' ? before.defaults : before.inherited)[k as keyof ForgeValues] ??
            FORGE_DEFAULTS[k as keyof ForgeEffective];
          if (k === 'connectors' && v === null) effective[k] = null;
        }
        qc.setQueryData<ForgeSettings>(key, {
          ...before,
          ...(scope === 'global' ? { global: own, inherited: effective as ForgeEffective } : { project: own }),
          effective: effective as ForgeEffective,
        });
      }
      try {
        const saved = await api<ForgeSettings>('/api/forge/settings', { method: 'PUT', body: { scope, values } });
        qc.setQueryData(key, saved);
        // the other scopes inherit from the global values
        void qc.invalidateQueries({
          queryKey: ['forge-settings'],
          predicate: (q) => q.queryKey[1] !== key[1],
        });
        if (Object.keys(values).some((k) => FINDING.includes(k)))
          for (const k of ['ai', 'ai-models', 'ai-skills', 'ai-limits']) void qc.invalidateQueries({ queryKey: [k] });
        return null;
      } catch (e) {
        if (before && o.optimistic !== false) qc.setQueryData(key, before);
        if (!o.quiet) toast.error(t(errorKey(e)));
        return errorKey(e);
      }
    },
    [qc, t],
  );
}

/** What a browser kept before D134 (localStorage), brought to the platform once and then forgotten here. */
export const OLD_KEYS = {
  choice: 'fk-atelier-choice',
  permission: 'fk-atelier-permission',
  connectors: 'fk-atelier-connectors-',
};

/**
 * On the Forge page's first load: the model, effort, speed, ultracode and permission picks this browser
 * kept go to the global settings, its connectors to each project's, if the platform has none yet (the
 * server decides: the first browser wins). The keys are removed once sent, so nothing reads them again.
 */
export function useForgeMigration() {
  const qc = useQueryClient();
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    const read = (k: string) => {
      try {
        return JSON.parse(localStorage.getItem(k) ?? 'null');
      } catch {
        return null;
      }
    };
    const connectorKeys = Object.keys(localStorage).filter((k) => k.startsWith(OLD_KEYS.connectors));
    const choice = read(OLD_KEYS.choice);
    const permission = localStorage.getItem(OLD_KEYS.permission);
    if (!choice && !permission && !connectorKeys.length) return;
    const connectors = Object.fromEntries(connectorKeys.map((k) => [k.slice(OLD_KEYS.connectors.length), read(k)]));
    void api<{ migrated: boolean }>('/api/forge/settings/migrate', {
      body: { ...(choice ? { choice } : {}), ...(permission ? { permission } : {}), connectors },
    })
      .then(() => {
        for (const k of [OLD_KEYS.choice, OLD_KEYS.permission, ...connectorKeys]) localStorage.removeItem(k);
        void qc.invalidateQueries({ queryKey: ['forge-settings'] });
      })
      .catch(() => {
        // the platform did not take them: they stay here, for the next visit
      });
  }, [qc]);
}
