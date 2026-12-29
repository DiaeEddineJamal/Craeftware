/*
 * What a project hands to whatever runs it (DECISIONS.md D83, BRIEF §2.5): `core/deploy.json`
 * for a platform to read, `core/DEPLOY.md` for a person. Both are written with the core and
 * fingerprinted, so an upgrade keeps them current. They describe the app; they never hold a
 * secret's value.
 */
import type { Stacks } from './core.js';

export type EnvVar = { name: string; required: boolean; secret: boolean; default: string | null; description: string };

export type DeployManifest = {
  '//': string;
  name: string;
  craeftware: string;
  stack: { backend: Stacks['backend'] };
  image: { dockerfile: string; context: string };
  port: { env: string; default: number };
  health: { path: string; okStatus: number; downStatus: number; startPeriodSeconds: number };
  database: { engine: 'postgresql'; minVersion: number; encoding: 'UTF8'; env: string };
  volumes: { path: string; env: string; purpose: string }[];
  env: EnvVar[];
};

/** The API refuses to start without these. */
const REQUIRED = new Set(['DATABASE_URL', 'JWT_SECRET']);
/** Values a platform must keep as secrets (the database address carries its password). */
const SECRET = /(SECRET|PASSWORD|TOKEN|_KEY)$|^DATABASE_URL$/;

/**
 * The variables of an .env.example: each with the comment above it as its description. A comment
 * covers the variables right under it, up to the next comment or blank line.
 */
export function parseEnvExample(text: string): EnvVar[] {
  const out: EnvVar[] = [];
  let comment: string[] = [];
  let afterVar = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      comment = [];
      continue;
    }
    if (line.startsWith('#')) {
      if (afterVar) comment = [];
      afterVar = false;
      comment.push(line.replace(/^#\s?/, ''));
      continue;
    }
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (!m) continue;
    const [, name, value] = m as unknown as [string, string, string];
    const secret = SECRET.test(name);
    afterVar = true;
    out.push({
      name,
      required: REQUIRED.has(name),
      secret,
      // a secret's example value is not a default
      default: value && !secret ? value : null,
      description: comment.filter((c) => !/copy to \.env/i.test(c)).join(' '),
    });
  }
  return out;
}

/** Variables only a Spring Boot project reads. */
const SPRING_ENV: EnvVar[] = [
  {
    name: 'SPRING_PORT',
    required: false,
    secret: false,
    default: null,
    description:
      'The local port of the Spring Boot side, reached by the Node server only (127.0.0.1). Default: a free port at each start.',
  },
  {
    name: 'JAVA_HOME',
    required: false,
    secret: false,
    default: null,
    description: 'Where the Java runtime is; the image sets it. Without it, `java` on the PATH is used.',
  },
];

export function deployManifest(o: {
  name: string;
  craeftware: string;
  backend: Stacks['backend'];
  envExample: string;
}): DeployManifest {
  return {
    '//': 'Craeftware core: generated, do not edit (CLAUDE.md). What this app needs to run; see core/DEPLOY.md.',
    name: o.name,
    craeftware: o.craeftware,
    stack: { backend: o.backend },
    image: { dockerfile: 'core/Dockerfile', context: '.' },
    port: { env: 'PORT', default: 4100 },
    // Spring Boot starts after the Node server's migrations: it needs longer
    health: {
      path: '/api/health',
      okStatus: 200,
      downStatus: 503,
      startPeriodSeconds: o.backend === 'spring' ? 60 : 20,
    },
    database: { engine: 'postgresql', minVersion: 14, encoding: 'UTF8', env: 'DATABASE_URL' },
    volumes: [{ path: '/app/uploads', env: 'UPLOAD_DIR', purpose: 'uploaded media (keep across deploys)' }],
    env: [...parseEnvExample(o.envExample), ...(o.backend === 'spring' ? SPRING_ENV : [])],
  };
}

const STACK = { express: 'Express', nest: 'Nest', spring: 'Spring Boot' } as const;

/** core/DEPLOY.md: the same, for a person. */
export function deployGuide(m: DeployManifest): string {
  const row = (v: EnvVar) =>
    `| \`${v.name}\` | ${v.required ? 'yes' : ''} | ${v.secret ? 'yes' : ''} | ${v.default ? `\`${v.default}\`` : ''} | ${v.description.replace(/\|/g, '\\|')} |`;
  const spring =
    m.stack.backend === 'spring'
      ? `
The modules run on Spring Boot, inside the same container: the Node server starts \`java -jar dist/spring/app.jar\` on a local port (127.0.0.1 only), waits for it, and stops with it. The image carries the Java runtime. If the Java side stops, the server stops too, so the platform restarts the container. \`/api/health\` answers \`modules: false\` and 503 while the Java side doesn't answer.
`
      : '';
  return `# Deploying ${m.name}

Craeftware core: generated, do not edit (CLAUDE.md). The same in machine-readable form: \`core/deploy.json\`.

The app is one container (Docker image built from \`core/Dockerfile\`, from the project's folder) and one PostgreSQL ${m.database.minVersion}+ database in UTF8. Craeftware ${m.craeftware}, back end: ${STACK[m.stack.backend]}.

\`\`\`
docker build -f core/Dockerfile -t ${m.name} .
docker run --env-file .env -p 4100:4100 -v ${m.name}-uploads:/app/uploads ${m.name}
\`\`\`
${spring}
## Behind HTTPS: set TRUST_PROXY

A deployment in HTTPS has something in front of this server: a reverse proxy (nginx, Caddy, Traefik), the platform's load balancer, a CDN. Set \`TRUST_PROXY\` to how many there are, usually \`TRUST_PROXY=1\`. Without it:

- every visitor counts as one address, so the limits on sign-in and on the public forms are shared by everyone;
- the activity log shows the proxy's address instead of the person's;
- an older browser's saves in the back office can be refused.

The server says so once in its log when it sees a proxy it wasn't told about. Never set it on a server reached directly: anyone could then pretend to be another address. The proxy must pass the \`Host\` header on, and set \`X-Forwarded-For\` and \`X-Forwarded-Proto\` itself.

## Health check

\`GET ${m.health.path}\` answers ${m.health.okStatus} with \`{ ok: true, db: true, version: { app, craeftware } }\` when the app can serve, and ${m.health.downStatus} with \`ok: false\` when the database${m.stack.backend === 'spring' ? ' or the Java side' : ''} doesn't answer. Allow ${m.health.startPeriodSeconds} seconds for the first start (migrations run then). The image's own HEALTHCHECK calls it.

## Storage

- \`${m.volumes[0]!.path}\`: ${m.volumes[0]!.purpose}. Mount a volume there (or set \`UPLOAD_DIR\`).
- The database: one per client, never shared. The app creates and migrates its tables at start.

## Environment

Secrets are marked: keep them in the platform's secret store, never in the image or the repository.

| Variable | Required | Secret | Default | What it is |
| -------- | -------- | ------ | ------- | ---------- |
${m.env.map(row).join('\n')}
`;
}
