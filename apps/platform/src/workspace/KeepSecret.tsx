/*
 * A password or a key found in a message (DECISIONS.md D211): kept as a variable of the project, and its name goes in
 * the message in its place. The person still sends it themself.
 */
import { useState } from 'react';
import { Button } from '@craeftware/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@craeftware/ui/dialog';
import { Input } from '@craeftware/ui/input';
import { Label } from '@craeftware/ui/label';
import { toast } from '@craeftware/ui/toast';
import { useQueryClient } from '@tanstack/react-query';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { useForgeSettings } from './forge-settings';

const NO_NAMES: string[] = [];

export type Keep = { text: string; found: { value: string; name?: string }[]; put(text: string): void };

/** The name it was given, as a variable's. */
const named = (name: string | undefined, i: number) =>
  name
    ?.replace(/([a-z])([A-Z])/g, '$1_$2')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^[\d_]+|_+$/g, '') || `SECRET_KEY${i ? `_${i + 1}` : ''}`;
/** What a value may show of itself: enough to be known, not to be used. */
const hint = (v: string) => `${v.slice(0, 4)}…${v.length > 16 ? v.slice(-2) : ''}`;

function Form({ projectId, keep, onClose }: { projectId: string; keep: Keep; onClose(): void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const known = useForgeSettings(projectId).data?.vars ?? NO_NAMES;
  const [names, setNames] = useState(() => {
    // never the name of another one, whose value would be lost
    const taken = new Set(known);
    return keep.found.map((f, i) => {
      const name = named(f.name, i);
      let free = name;
      for (let n = 2; taken.has(free); n++) free = `${name}_${n}`;
      taken.add(free);
      return free;
    });
  });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const values = Object.fromEntries(keep.found.map((f, i) => [names[i]!.trim(), f.value]));
      await api(`/api/forge/env/${projectId}`, { method: 'PUT', body: { values } });
      void qc.invalidateQueries({ queryKey: ['forge-settings'] });
      keep.put(keep.found.reduce((text, f, i) => text.split(f.value).join(names[i]!.trim()), keep.text));
      toast.success(t('secret_kept'));
      onClose();
    } catch (e) {
      toast.error(t(errorKey(e)));
      setBusy(false);
    }
  };
  // two of one name would lose one
  const ok = names.every((n) => n.trim()) && new Set(names.map((n) => n.trim())).size === names.length;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (ok && !busy) void save();
      }}
      className="grid gap-4"
    >
      {keep.found.map((f, i) => (
        <div key={f.value} className="grid gap-1.5">
          <Label htmlFor={`secret-${i}`}>
            {t('secret_name')}{' '}
            <bdi dir="ltr" className="font-mono text-xs font-normal text-muted-foreground">
              {hint(f.value)}
            </bdi>
          </Label>
          <Input
            id={`secret-${i}`}
            dir="ltr"
            className="font-mono"
            autoComplete="off"
            spellCheck={false}
            value={names[i]}
            onChange={(e) => setNames((all) => all.map((n, k) => (k === i ? e.target.value.toUpperCase() : n)))}
          />
          {known.includes(names[i]!.trim()) ? <p className="text-xs text-warning">{t('secret_replaces')}</p> : null}
        </div>
      ))}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          {t('secret_back')}
        </Button>
        <Button type="submit" disabled={!ok || busy}>
          {t('secret_keep_do')}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function KeepSecret({ projectId, keep, onClose }: { projectId: string; keep: Keep | null; onClose(): void }) {
  const { t } = useI18n();
  return (
    <Dialog open={!!keep} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('secret_keep')}</DialogTitle>
          <DialogDescription>{t('secret_keep_lead')}</DialogDescription>
        </DialogHeader>
        {keep ? <Form projectId={projectId} keep={keep} onClose={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}
