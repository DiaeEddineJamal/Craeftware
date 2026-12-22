/* Dates and numbers in the interface language. */

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 86400],
  ['month', 30 * 86400],
  ['week', 7 * 86400],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
];

/** "il y a 3 h", "3 hours ago", "منذ 3 ساعات". */
export function timeAgo(date: string | Date, locale: string, now = Date.now()): string {
  const seconds = Math.round((new Date(date).getTime() - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  for (const [unit, size] of UNITS) if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  return rtf.format(0, 'second');
}

export const formatDate = (date: string | Date, locale: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(date));

export const formatNumber = (n: number, locale: string) => new Intl.NumberFormat(locale).format(n);

/** An address of the client's site. */
export const siteHref = (siteUrl: string, route: string) => siteUrl.replace(/\/$/, '') + route;
