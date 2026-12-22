/*
 * The back office's menu, built from the site definition and what the user may open. The same list
 * feeds the sidebar and the Ctrl+K palette, so every screen is reachable from both.
 */
import {
  Briefcase,
  Browser,
  CalendarBlank,
  Car,
  ChatCircleText,
  ClockCounterClockwise,
  Files,
  IdentificationCard,
  Images,
  type Icon,
  Layout,
  Newspaper,
  Package,
  Question,
  ShieldCheck,
  SlidersHorizontal,
  SquareHalfBottom,
  SquaresFour,
  Stack,
  Trash,
  Tray,
  UsersThree,
} from '@phosphor-icons/react';
import type { Label } from '@frescokit/schema';
import type { AdminSchema } from '@/api/schema';
import type { MessageKey } from '@/i18n/messages';
import { can, SUPERADMIN, type Admin } from './session';

export type NavItem = { to: string; label: Label | { key: MessageKey }; icon: Icon; badge?: number };
export type NavGroup = { key: string; label?: MessageKey; items: NavItem[] };

const ui = (key: MessageKey) => ({ key });

/**
 * No two rows with the same glyph (D96): a settings screen or a collection gets an icon from what it
 * is, read from its key; anything else keeps a neutral one.
 */
const pick = (key: string, table: [RegExp, Icon][], fallback: Icon) =>
  table.find(([re]) => re.test(key.toLowerCase()))?.[1] ?? fallback;
export const settingsIcon = (key: string) =>
  pick(
    key,
    [
      [/identit|site|brand|general/, IdentificationCard],
      [/header|menu|nav/, Browser],
      [/footer/, SquareHalfBottom],
    ],
    SlidersHorizontal,
  );
export const collectionIcon = (name: string) =>
  pick(
    name,
    [
      [/news|blog|article|post|actualit/, Newspaper],
      [/event|agenda|calendar/, CalendarBlank],
      [/product|offer|catalog/, Package],
      [/car|vehicle|model|vehicule/, Car],
      [/job|career|offre/, Briefcase],
      [/faq|question/, Question],
      [/testimonial|review|temoign/, ChatCircleText],
      [/team|member|people|staff/, UsersThree],
    ],
    Stack,
  );

export function buildNav(schema: AdminSchema, me: Admin, unread = 0): NavGroup[] {
  const content: NavItem[] = [];
  if (can(me, 'pages')) {
    content.push({ to: '/pages', label: ui('nav_pages'), icon: Files });
    content.push({ to: '/custom-pages', label: ui('nav_custom_pages'), icon: Layout });
  }
  for (const c of schema.collections)
    if (can(me, `collection:${c.name}`))
      content.push({ to: `/collections/${c.name}`, label: c.label, icon: collectionIcon(c.name) });

  const appearance = schema.settings
    .filter((s) => can(me, `settings:${s.key}`))
    .map<NavItem>((s) => ({ to: `/settings/${s.key}`, label: s.label, icon: settingsIcon(s.key) }));

  const management: NavItem[] = [];
  if (can(me, 'media')) management.push({ to: '/media', label: ui('nav_media'), icon: Images });
  if (can(me, 'submissions'))
    management.push({ to: '/submissions', label: ui('nav_submissions'), icon: Tray, badge: unread || undefined });
  if (can(me, 'privacy')) management.push({ to: '/privacy', label: ui('nav_privacy'), icon: ShieldCheck });

  // where what they may delete goes
  if (content.length) management.push({ to: '/bin', label: ui('nav_bin'), icon: Trash });

  const admin: NavItem[] =
    me.role === SUPERADMIN
      ? [
          { to: '/team', label: ui('nav_team'), icon: UsersThree },
          { to: '/activity', label: ui('nav_activity'), icon: ClockCounterClockwise },
        ]
      : [];

  return [
    { key: 'home', items: [{ to: '/', label: ui('nav_dashboard'), icon: SquaresFour }] },
    { key: 'content', label: 'nav_content' as const, items: content },
    { key: 'appearance', label: 'nav_appearance' as const, items: appearance },
    { key: 'management', label: 'nav_management' as const, items: management },
    { key: 'admin', label: 'nav_admin' as const, items: admin },
  ].filter((g) => g.items.length);
}

/** A menu label as text, whether it comes from the site definition or from our own texts. */
export const navLabel = (l: NavItem['label'], i18n: { t(k: MessageKey): string; label(l: Label): string }): string =>
  typeof l === 'object' && l !== null && 'key' in l ? i18n.t(l.key as MessageKey) : i18n.label(l as Label);
