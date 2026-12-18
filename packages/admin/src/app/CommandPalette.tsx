/*
 * Ctrl+K (Cmd+K): every screen and the common actions, by typing. It opens instantly: nothing
 * triggered from the keyboard is animated (BRIEF §4.3).
 */
import { Desktop, Moon, SignOut, Sun, Translate } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '@/i18n/i18n';
import { UI_LOCALES } from '@/i18n/messages';
import { useTheme } from '@/theme/theme';
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/ui/base/command';
import { navLabel, type NavGroup } from './nav';
import { useSignOut } from './session';

export function useCommandPalette() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return { open, setOpen };
}

export function CommandPalette({
  nav,
  open,
  onOpenChange,
}: {
  nav: NavGroup[];
  open: boolean;
  onOpenChange(o: boolean): void;
}) {
  const i18n = useI18n();
  const { t, locale, setLocale } = i18n;
  const { setMode } = useTheme();
  const navigate = useNavigate();
  const signOut = useSignOut();
  const run = (fn: () => void) => () => {
    onOpenChange(false);
    fn();
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('palette_title')}
      description={t('palette_placeholder')}
      // instant: no enter or exit animation for a keyboard-opened dialog
      className="animate-none! data-closed:animate-none! data-open:animate-none!"
    >
      <Command>
        <CommandInput placeholder={t('palette_placeholder')} />
        <CommandList>
          <CommandEmpty>{t('palette_none')}</CommandEmpty>
          <CommandGroup heading={t('palette_go')}>
            {nav.flatMap((g) =>
              g.items.map((item) => {
                const label = navLabel(item.label, i18n);
                const Icon = item.icon;
                return (
                  <CommandItem key={item.to} value={`${label} ${item.to}`} onSelect={run(() => navigate(item.to))}>
                    <Icon />
                    {label}
                  </CommandItem>
                );
              }),
            )}
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading={t('palette_actions')}>
            <CommandItem onSelect={run(() => setMode('light'))}>
              <Sun />
              {t('theme')}: {t('theme_light')}
            </CommandItem>
            <CommandItem onSelect={run(() => setMode('dark'))}>
              <Moon />
              {t('theme')}: {t('theme_dark')}
            </CommandItem>
            <CommandItem onSelect={run(() => setMode('system'))}>
              <Desktop />
              {t('theme')}: {t('theme_system')}
            </CommandItem>
            {UI_LOCALES.filter((l) => l.code !== locale).map((l) => (
              <CommandItem key={l.code} value={`language ${l.label}`} onSelect={run(() => setLocale(l.code))}>
                <Translate />
                {t('switch_language', { language: l.label })}
              </CommandItem>
            ))}
            <CommandItem onSelect={run(() => void signOut())}>
              <SignOut />
              {t('sign_out')}
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
