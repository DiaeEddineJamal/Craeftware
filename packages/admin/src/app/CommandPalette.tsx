/*
 * Ctrl+K (Cmd+K): every screen and the common actions, by typing. beUI's command palette, which
 * listens for the shortcut itself; it opens instantly: nothing triggered from the keyboard is
 * animated (BRIEF §4.3).
 */
import { Desktop, Moon, SignOut, Sun, Translate } from '@phosphor-icons/react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '@/i18n/i18n';
import { UI_LOCALES } from '@/i18n/messages';
import { useTheme } from '@craeftware/ui/theme/theme';
import { CommandPalette as BeCommandPalette, type CommandItem } from '@craeftware/ui/motion/command-palette';
import { navLabel, type NavGroup } from './nav';
import { useSignOut } from './session';

export function useCommandPalette() {
  const [open, setOpen] = useState(false);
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
  const go = t('palette_go');
  const actions = t('palette_actions');

  const items: CommandItem[] = [
    ...nav.flatMap((g) =>
      g.items.map((item) => ({
        id: `go:${item.to}`,
        label: navLabel(item.label, i18n),
        group: go,
        keywords: [item.to],
        icon: item.icon,
        onSelect: () => navigate(item.to),
      })),
    ),
    {
      id: 'theme:light',
      label: `${t('theme')}: ${t('theme_light')}`,
      group: actions,
      icon: Sun,
      onSelect: () => setMode('light'),
    },
    {
      id: 'theme:dark',
      label: `${t('theme')}: ${t('theme_dark')}`,
      group: actions,
      icon: Moon,
      onSelect: () => setMode('dark'),
    },
    {
      id: 'theme:system',
      label: `${t('theme')}: ${t('theme_system')}`,
      group: actions,
      icon: Desktop,
      onSelect: () => setMode('system'),
    },
    ...UI_LOCALES.filter((l) => l.code !== locale).map((l) => ({
      id: `language:${l.code}`,
      label: t('switch_language', { language: l.label }),
      group: actions,
      keywords: ['language', 'langue', 'لغة'],
      icon: Translate,
      onSelect: () => setLocale(l.code),
    })),
    { id: 'sign-out', label: t('sign_out'), group: actions, icon: SignOut, onSelect: () => void signOut() },
  ];

  return (
    <BeCommandPalette
      items={items}
      open={open}
      onOpenChange={onOpenChange}
      placeholder={t('palette_placeholder')}
      emptyMessage={t('palette_none')}
      labels={{ dialog: t('palette_title') }}
    />
  );
}
