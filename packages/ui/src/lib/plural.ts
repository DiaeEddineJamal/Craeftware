/*
 * Plurals in the interface catalogues (D95): "{n} field(s)" reads as unfinished. A message may hold
 * `{n, plural, one {# field} other {# fields}}`, a small part of ICU's syntax: the categories of
 * Intl.PluralRules (zero, one, two, few, many, other; Arabic uses all six) and exact matches like `=0`.
 * `#` is the number. Run after the catalogue's own `{name}` replacement, which leaves these alone.
 */
const BLOCK = /\{(\w+), plural,((?:\s*(?:=\d+|zero|one|two|few|many|other)\s*\{[^{}]*\})+)\s*\}/g;
const FORM = /(=\d+|zero|one|two|few|many|other)\s*\{([^{}]*)\}/g;

export function plural(text: string, locale: string, params?: Record<string, string | number>): string {
  if (!params || !text.includes(', plural,')) return text;
  const rules = new Intl.PluralRules(locale);
  return text.replace(BLOCK, (whole, name: string, body: string) => {
    if (!(name in params)) return whole;
    const n = Number(params[name]);
    const forms = new Map<string, string>();
    for (const [, key, form] of body.matchAll(FORM)) forms.set(key!, form!);
    const form = forms.get(`=${n}`) ?? forms.get(rules.select(n)) ?? forms.get('other') ?? '';
    return form.replace(/#/g, String(params[name]));
  });
}
