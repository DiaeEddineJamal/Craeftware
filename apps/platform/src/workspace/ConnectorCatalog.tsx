/*
 * The connectors FrescoKit offers ready-made (DECISIONS.md D116), grouped by what they are for, each
 * with its service's own mark (Simple Icons, CC0) and the command or address its makers publish. A
 * connector that needs a key says which and where it comes from; the key is typed once and kept in
 * the platform's data.
 */
import { MaskHappy } from '@phosphor-icons/react';
import type { SVGProps } from 'react';
import {
  siCloudflare,
  siFigma,
  siGithub,
  siGooglechrome,
  siLinear,
  siNeon,
  siNotion,
  siSentry,
  siStripe,
  siSupabase,
  siVercel,
  type SimpleIcon,
} from 'simple-icons';
import { cn } from '@frescokit/ui/lib/utils';
import type { MessageKey } from '@/i18n/messages';
import type { Connector } from './Connectors';

export type Category = 'data' | 'deploy' | 'code' | 'browser' | 'design' | 'docs' | 'work';
export const CATEGORIES: Category[] = ['data', 'deploy', 'code', 'browser', 'design', 'docs', 'work'];

export type CatalogItem = {
  id: string;
  label: string;
  category: Category;
  /** One line on what it lets the AI do. */
  lead: MessageKey;
  /** Where its key comes from, when it needs one. */
  guide?: MessageKey;
  /** The page that creates its key (D116). */
  keyUrl?: string;
  /** Its address among the person's claude.ai connectors, when Claude offers it there: sign-in instead of a key. */
  account?: string;
  /** The connector to save; secret is the name of the environment variable that holds its key. */
  value: Omit<Connector, 'enabled' | 'env'> & { secret?: string };
  icon: SimpleIcon | 'playwright' | 'context7';
};

export const CATALOG: CatalogItem[] = [
  {
    id: 'supabase',
    keyUrl: 'https://supabase.com/dashboard/account/tokens',
    account: 'mcp.supabase.com',
    label: 'Supabase',
    category: 'data',
    lead: 'cat_supabase',
    guide: 'conn_guide_supabase',
    icon: siSupabase,
    value: {
      name: 'supabase',
      kind: 'stdio',
      command: 'npx',
      args: ['-y', '@supabase/mcp-server-supabase@latest'],
      secret: 'SUPABASE_ACCESS_TOKEN',
    },
  },
  {
    id: 'neon',
    keyUrl: 'https://console.neon.tech/app/settings/api-keys',
    account: 'mcp.neon.tech',
    label: 'Neon',
    category: 'data',
    lead: 'cat_neon',
    guide: 'conn_guide_neon',
    icon: siNeon,
    value: {
      name: 'neon',
      kind: 'http',
      url: 'https://mcp.neon.tech/mcp',
      tokenEnv: 'NEON_API_KEY',
      secret: 'NEON_API_KEY',
    },
  },
  {
    id: 'vercel',
    keyUrl: 'https://vercel.com/account/settings/tokens',
    account: 'mcp.vercel.com',
    label: 'Vercel',
    category: 'deploy',
    lead: 'cat_vercel',
    guide: 'cat_guide_vercel',
    icon: siVercel,
    value: {
      name: 'vercel',
      kind: 'http',
      url: 'https://mcp.vercel.com',
      tokenEnv: 'VERCEL_TOKEN',
      secret: 'VERCEL_TOKEN',
    },
  },
  {
    id: 'cloudflare',
    label: 'Cloudflare Docs',
    category: 'deploy',
    lead: 'cat_cloudflare',
    icon: siCloudflare,
    value: { name: 'cloudflare-docs', kind: 'http', url: 'https://docs.mcp.cloudflare.com/mcp' },
  },
  {
    id: 'github',
    keyUrl: 'https://github.com/settings/personal-access-tokens/new',
    label: 'GitHub',
    category: 'code',
    lead: 'cat_github',
    guide: 'conn_guide_github',
    icon: siGithub,
    value: {
      name: 'github',
      kind: 'http',
      url: 'https://api.githubcopilot.com/mcp/',
      tokenEnv: 'GITHUB_PERSONAL_ACCESS_TOKEN',
      secret: 'GITHUB_PERSONAL_ACCESS_TOKEN',
    },
  },
  {
    id: 'sentry',
    keyUrl: 'https://sentry.io/settings/account/api/auth-tokens/',
    account: 'mcp.sentry.dev',
    label: 'Sentry',
    category: 'code',
    lead: 'cat_sentry',
    guide: 'cat_guide_sentry',
    icon: siSentry,
    value: {
      name: 'sentry',
      kind: 'stdio',
      command: 'npx',
      args: ['-y', '@sentry/mcp-server@latest'],
      secret: 'SENTRY_ACCESS_TOKEN',
    },
  },
  {
    id: 'playwright',
    label: 'Playwright',
    category: 'browser',
    lead: 'cat_playwright',
    icon: 'playwright',
    value: { name: 'playwright', kind: 'stdio', command: 'npx', args: ['-y', '@playwright/mcp@latest'] },
  },
  {
    id: 'chrome-devtools',
    label: 'Chrome DevTools',
    category: 'browser',
    lead: 'cat_chrome',
    icon: siGooglechrome,
    value: { name: 'chrome-devtools', kind: 'stdio', command: 'npx', args: ['-y', 'chrome-devtools-mcp@latest'] },
  },
  {
    id: 'figma',
    account: 'mcp.figma.com',
    label: 'Figma',
    category: 'design',
    lead: 'cat_figma',
    guide: 'cat_guide_figma',
    icon: siFigma,
    value: { name: 'figma', kind: 'http', url: 'http://127.0.0.1:3845/mcp' },
  },
  {
    id: 'context7',
    label: 'Context7',
    category: 'docs',
    lead: 'cat_context7',
    icon: 'context7',
    value: { name: 'context7', kind: 'http', url: 'https://mcp.context7.com/mcp' },
  },
  {
    id: 'notion',
    keyUrl: 'https://www.notion.so/profile/integrations',
    account: 'mcp.notion.com',
    label: 'Notion',
    category: 'docs',
    lead: 'cat_notion',
    guide: 'cat_guide_notion',
    icon: siNotion,
    value: {
      name: 'notion',
      kind: 'stdio',
      command: 'npx',
      args: ['-y', '@notionhq/notion-mcp-server'],
      secret: 'NOTION_TOKEN',
    },
  },
  {
    id: 'linear',
    keyUrl: 'https://linear.app/settings/account/security',
    account: 'mcp.linear.app',
    label: 'Linear',
    category: 'work',
    lead: 'cat_linear',
    guide: 'cat_guide_linear',
    icon: siLinear,
    value: {
      name: 'linear',
      kind: 'http',
      url: 'https://mcp.linear.app/mcp',
      tokenEnv: 'LINEAR_API_KEY',
      secret: 'LINEAR_API_KEY',
    },
  },
  {
    id: 'stripe',
    keyUrl: 'https://dashboard.stripe.com/apikeys',
    account: 'mcp.stripe.com',
    label: 'Stripe',
    category: 'work',
    lead: 'cat_stripe',
    guide: 'cat_guide_stripe',
    icon: siStripe,
    value: {
      name: 'stripe',
      kind: 'http',
      url: 'https://mcp.stripe.com',
      tokenEnv: 'STRIPE_SECRET_KEY',
      secret: 'STRIPE_SECRET_KEY',
    },
  },
];

/** Where claude.ai connectors are signed in to, as in Claude's desktop app. */
export const CLAUDE_CONNECTORS_PAGE = 'https://claude.ai/settings/connectors';

/** A connector already set up in Claude Code or Codex (server/connectors-found.ts). */
export type Found = {
  name: string;
  source: 'claude-account' | 'claude' | 'codex';
  target: string;
  state: 'connected' | 'needs-sign-in' | 'failed' | 'unknown';
};

/** The catalogue entry a found connector is, by its address or its name. */
export const catalogOfFound = (f: Found) =>
  CATALOG.find(
    (c) =>
      (c.account && f.target.includes(c.account)) ||
      (c.value.url && f.target.startsWith(c.value.url)) ||
      c.label.toLowerCase() === f.name.toLowerCase() ||
      c.value.name === f.name.toLowerCase(),
  );

/** The catalogue entry a saved connector came from, by its name. */
export const catalogOf = (name: string) => CATALOG.find((c) => c.value.name === name);

/** A brand colour dark enough to vanish on a dark tile is drawn in the text colour instead. */
const tooDark = (hex: string) => {
  const n = parseInt(hex, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 70;
};

/** A service's mark on its tile; a plug-shaped tile for a connector of one's own. */
export function ServiceMark({ item, name, className }: { item?: CatalogItem; name: string; className?: string }) {
  const tile = cn('grid shrink-0 place-items-center rounded-lg border bg-background', className ?? 'size-9');
  if (!item)
    return (
      <span aria-hidden className={cn(tile, 'font-mono text-xs font-semibold text-muted-foreground uppercase')}>
        {name.slice(0, 2)}
      </span>
    );
  if (item.icon === 'playwright')
    return (
      <span aria-hidden className={tile}>
        <MaskHappy weight="fill" className="size-[55%] text-[#2EAD33]" />
      </span>
    );
  if (item.icon === 'context7')
    return (
      <span aria-hidden className={cn(tile, 'font-mono text-[11px] font-bold text-foreground')}>
        C7
      </span>
    );
  const icon = item.icon;
  return (
    <span aria-hidden className={tile}>
      <BrandSvg icon={icon} className="size-[55%]" style={tooDark(icon.hex) ? undefined : { color: `#${icon.hex}` }} />
    </span>
  );
}

function BrandSvg({ icon, ...props }: { icon: SimpleIcon } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
      <path d={icon.path} />
    </svg>
  );
}
