// beUI's lib/favicon.ts, shipped with https://beui.dev/r/citations.json (MIT, © 2026 Saurabh Chauhan;
// checked 2026-12-21): copied as published.

/** Resolve a website URL to its conventional root favicon location. */
export function getFaviconUrl(value: string) {
  try {
    return new URL('/favicon.ico', value).toString();
  } catch {
    return null;
  }
}
