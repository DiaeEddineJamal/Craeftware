/*
 * The connectors Cræftware offers ready-made (DECISIONS.md D116), grouped by what they are for, each
 * with its service's own mark (Simple Icons, CC0; connector-logos/ for those it has not, D174) and the
 * command or address its makers publish. A connector that needs a key says which and where it comes from; the key is typed once and kept in
 * the platform's data.
 */
import type { SVGProps } from 'react';
import {
  siAsana,
  siAtlassian,
  siBlender,
  siBox,
  siClaude,
  siCloudflare,
  siDatadog,
  siElevenlabs,
  siFigma,
  siGithub,
  siGooglebigquery,
  siGooglechrome,
  siHubspot,
  siIntercom,
  siLinear,
  siNeon,
  siNotion,
  siOdoo,
  siPagerduty,
  siRender,
  siSentry,
  siShadcnui,
  siStripe,
  siSupabase,
  siVercel,
  type SimpleIcon,
} from 'simple-icons';
import { cn } from '@craeftware/ui/lib/utils';
import type { MessageKey } from '@/i18n/messages';
import { pigmentOf } from '@/Monogram';
import type { Connector } from './Connectors';
import adobe from './connector-logos/adobe.svg';
import canva from './connector-logos/canva.svg';
import context7 from './connector-logos/context7.svg';
import gmail from './connector-logos/gmail.svg';
import googleCalendar from './connector-logos/google-calendar.svg';
import googleDocs from './connector-logos/google-docs.svg';
import googleDrive from './connector-logos/drive.svg';
import googleSheets from './connector-logos/google-sheets.svg';
import googleSlides from './connector-logos/google-slides.svg';
import monday from './connector-logos/monday.svg';
import playwright from './connector-logos/playwright.svg';
import slack from './connector-logos/slack.svg';

export type Category = 'data' | 'deploy' | 'code' | 'browser' | 'design' | 'docs' | 'work';
export const CATEGORIES: Category[] = ['data', 'deploy', 'code', 'browser', 'design', 'docs', 'work'];

/** A mark from Simple Icons, or the address of a drawing. */
type Logo = SimpleIcon | string;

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
  icon: Logo;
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
    icon: playwright,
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
    icon: context7,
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

/** Its name to read: a Claude Code plugin's server is "plugin:engineering:slack". */
export const nameOfFound = (f: Pick<Found, 'name'>) => {
  const own = f.name.startsWith('plugin:') ? f.name.split(':').at(-1)! : f.name;
  return own === f.name ? own : own.charAt(0).toUpperCase() + own.slice(1);
};

/** The catalogue entry a found connector is, by its address or its name. */
export const catalogOfFound = (f: Found) => {
  const name = nameOfFound(f).toLowerCase();
  return CATALOG.find(
    (c) =>
      (c.account && f.target.includes(c.account)) ||
      (c.value.url && f.target.startsWith(c.value.url)) ||
      c.label.toLowerCase() === name ||
      c.value.name === name,
  );
};

/** The marks of services outside the catalogue, by the connector's name or its makers' address. */
const LOGOS: [RegExp, Logo][] = [
  [/^slack$|mcp\.slack\.com/i, slack],
  [/^eleven ?labs|\.elevenlabs\.io/i, siElevenlabs],
  [/^gmail$|gmailmcp\.googleapis/i, gmail],
  [/^google drive$|drivemcp\.googleapis/i, googleDrive],
  [/^google calendar$|calendarmcp\.googleapis/i, googleCalendar],
  [/^google sheets$|sheetsmcp\.googleapis/i, googleSheets],
  [/^google slides$|slidesmcp\.googleapis/i, googleSlides],
  [/^google docs$|docsmcp\.googleapis/i, googleDocs],
  [/bigquery/i, siGooglebigquery],
  [/^canva$|mcp\.canva\.com/i, canva],
  [/^monday(\.com)?$|mcp\.monday\.com/i, monday],
  [/^adobe\b|\.adobe\.io/i, adobe],
  [/^(atlassian|jira|confluence)\b|mcp\.atlassian\.com/i, siAtlassian],
  [/^asana$|mcp\.asana\.com/i, siAsana],
  [/^box$|mcp\.box\.com/i, siBox],
  [/^cloudflare\b|mcp\.cloudflare\.com/i, siCloudflare],
  [/^datadog$|mcp\.datadoghq\.com/i, siDatadog],
  [/^hubspot$|mcp\.hubspot\.com/i, siHubspot],
  [/^intercom$|mcp\.intercom\.com/i, siIntercom],
  [/^odoo\b/i, siOdoo],
  [/^pagerduty$|mcp\.pagerduty\.com/i, siPagerduty],
  [/^render$|mcp\.render\.com/i, siRender],
  [/^shadcn/i, siShadcnui],
  [/^blender\b/i, siBlender],
  // Claude's own: Meetings, Claude Docs, Claude Data
  [/\/\/api\.anthropic\.com\//i, siClaude],
];
const logoOf = (name: string, target = ''): Logo | undefined =>
  LOGOS.find(([is]) => is.test(name) || is.test(target))?.[1];

/** The catalogue entry a saved connector came from, by its name. */
export const catalogOf = (name: string) => CATALOG.find((c) => c.value.name === name);

/** A brand colour dark enough to vanish on a dark tile is drawn in the text colour instead. */
const tooDark = (hex: string) => {
  const n = parseInt(hex, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 70;
};

/**
 * A service's own mark on its tile. One nobody drew a mark for gets its initial, on a tile tinted with a
 * colour of its own (the projects' pigments, so it never changes).
 */
export function ServiceMark({
  item,
  name,
  target,
  className,
}: {
  item?: CatalogItem;
  name: string;
  /** The connector's address, which tells the service whatever it was named. */
  target?: string;
  className?: string;
}) {
  const tile = cn('grid shrink-0 place-items-center overflow-hidden rounded-lg border', className ?? 'size-9');
  const icon = item?.icon ?? logoOf(name, target);
  if (!icon) {
    const pigment = pigmentOf(name);
    return (
      <span
        aria-hidden
        className={cn(tile, '@container border-transparent')}
        style={{
          background: `linear-gradient(160deg, color-mix(in oklab, ${pigment} 78%, white), ${pigment})`,
          boxShadow: 'inset 0 1px 0 rgb(255 255 255 / 0.22)',
        }}
      >
        <span className="text-[46cqw] leading-none font-semibold text-white">
          {(name.replace(/[^\p{L}\p{N}]/gu, '')[0] ?? '?').toUpperCase()}
        </span>
      </span>
    );
  }
  return (
    <span aria-hidden className={cn(tile, 'bg-background')}>
      {typeof icon === 'string' ? (
        <img src={icon} alt="" draggable={false} className="size-[60%] object-contain" />
      ) : (
        <BrandSvg
          icon={icon}
          className="size-[55%]"
          style={tooDark(icon.hex) ? undefined : { color: `#${icon.hex}` }}
        />
      )}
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
