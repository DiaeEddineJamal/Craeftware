/*
 * Craeftware core. Do not edit (CLAUDE.md).
 *
 * Languages, the same rules as the engine's (@craeftware/schema locales.ts, DECISIONS.md D5, D17):
 * a localized field stores one value per language inline ({ fr: …, en: …, ar: … }); a plain value
 * where a localized one is expected counts as the default language. An editor works in one
 * language at a time: they read that language's values only, and what they save is merged into the
 * other languages. The spec suite checks that Java and the engine agree.
 */
package craeftware.core;

import static craeftware.core.Json.MISSING;
import static craeftware.core.Json.at;
import static craeftware.core.Json.isNullish;

import craeftware.core.ModuleDef.Field;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

public final class Locales {
  private Locales() {}

  public static final Set<String> TEXT_TYPES = Set.of("text", "textarea", "richtext");
  /** Stands for the label of a link field when it is read or stored per language. */
  private static final Field LINK_LABEL = new Field("text", "label", null, "label", List.of());

  /** Whether a field's value is stored per language (for a link, its label). */
  public static boolean isLocalized(Field f, SiteContext ctx) {
    if (f.type().equals("group") || f.type().equals("list")) return false;
    if (f.type().equals("link")) return f.localized() != null ? f.localized() : ctx.localizeByDefault();
    return f.localized() != null ? f.localized() : ctx.localizeByDefault() && TEXT_TYPES.contains(f.type());
  }

  @SuppressWarnings("unchecked")
  private static Map<String, Object> map(Object v) {
    return (Map<String, Object>) v;
  }

  private static Map<String, Object> copy(Object v) {
    return new LinkedHashMap<>(map(v));
  }

  /** Whether a stored value is a per-language map (every key is a language of the site). */
  public static boolean isLocaleMap(Object v, List<String> locales) {
    return v instanceof Map<?, ?> m && !m.isEmpty() && locales.containsAll(m.keySet());
  }

  /** The per-language map of a stored value; a plain value counts as the default language. */
  public static Map<String, Object> localeMap(Object v, SiteContext ctx, Field field) {
    if (isLocaleMap(v, ctx.locales())) return map(v);
    if (field != null && TEXT_TYPES.contains(field.type()) && v instanceof Map) return map(v);
    Map<String, Object> out = new LinkedHashMap<>();
    if (v != MISSING) out.put(ctx.defaultLocale(), v);
    return out;
  }

  /** Empty for display: nothing, blank text, an empty rich text, an image or link with nothing in it. */
  public static boolean isEmpty(Object v) {
    if (isNullish(v)) return true;
    if (v instanceof String s)
      return s.replaceAll("<[^>]*>", "").replace("&nbsp;", " ").strip().isEmpty()
          && !s.toLowerCase().matches("(?s).*<(img|video|iframe).*");
    if (v instanceof List<?> l) return l.isEmpty();
    if (v instanceof Map<?, ?> m) {
      if (m.containsKey("src")) return !Json.truthy(m.get("src"));
      if (m.containsKey("href") || m.containsKey("label"))
        return !Json.truthy(at(m, "href")) && !Json.truthy(at(m, "label"));
      return m.isEmpty();
    }
    return false;
  }

  /** One language of a stored value: the one asked for, else the default, else the first that has one. */
  public static Object pick(Object value, String locale, SiteContext ctx, Field field) {
    Map<String, Object> m = localeMap(value, ctx, field);
    List<String> order = new ArrayList<>(List.of(locale, ctx.defaultLocale()));
    order.addAll(ctx.locales());
    for (String code : order) {
      Object v = at(m, code);
      if (!isEmpty(v)) return v;
    }
    Object v = at(m, locale);
    if (isNullish(v)) v = at(m, ctx.defaultLocale());
    return v == MISSING ? null : v;
  }

  private static Map<String, Object> onlySiteLocales(Map<String, Object> m, SiteContext ctx) {
    Map<String, Object> out = new LinkedHashMap<>();
    for (String c : ctx.locales()) if (m.containsKey(c)) out.put(c, m.get(c));
    return out;
  }

  /** Content ready to store: every localized field a per-language map of the site's languages. */
  public static Object normalize(List<Field> fields, Object data, SiteContext ctx) {
    if (!(data instanceof Map)) return data;
    Map<String, Object> out = copy(data);
    for (Field f : fields) {
      if (!map(data).containsKey(f.name())) continue;
      Object v = map(data).get(f.name());
      switch (f.type()) {
        case "group" -> out.put(f.name(), normalize(f.fields(), v, ctx));
        case "list" -> {
          if (v instanceof List<?> l) out.put(f.name(), l.stream().map(i -> normalize(f.fields(), i, ctx)).toList());
        }
        case "link" -> {
          if (isLocalized(f, ctx) && v instanceof Map<?, ?> m && m.containsKey("label")) {
            Map<String, Object> link = copy(v);
            link.put("label", onlySiteLocales(localeMap(m.get("label"), ctx, LINK_LABEL), ctx));
            out.put(f.name(), link);
          }
        }
        default -> {
          if (isLocalized(f, ctx)) out.put(f.name(), onlySiteLocales(localeMap(v, ctx, f), ctx));
        }
      }
    }
    return out;
  }

  /** Content for an editor working in one language: that language's own values, no fallback. */
  public static Object forLocale(List<Field> fields, Object data, String locale, SiteContext ctx) {
    if (!(data instanceof Map)) return data;
    Map<String, Object> out = copy(data);
    for (Field f : fields) {
      if (!map(data).containsKey(f.name())) continue;
      Object v = map(data).get(f.name());
      switch (f.type()) {
        case "group" -> out.put(f.name(), forLocale(f.fields(), v, locale, ctx));
        case "list" -> {
          if (v instanceof List<?> l)
            out.put(f.name(), l.stream().map(i -> forLocale(f.fields(), i, locale, ctx)).toList());
        }
        case "link" -> {
          if (isLocalized(f, ctx) && v instanceof Map<?, ?> m) {
            Map<String, Object> link = copy(v);
            Object label = at(localeMap(at(m, "label"), ctx, LINK_LABEL), locale);
            link.put("label", isNullish(label) ? "" : label);
            out.put(f.name(), link);
          }
        }
        default -> {
          if (isLocalized(f, ctx)) {
            Object one = at(localeMap(v, ctx, f), locale);
            out.put(f.name(), !isNullish(one) ? one : TEXT_TYPES.contains(f.type()) ? "" : null);
          }
        }
      }
    }
    return out;
  }

  /**
   * What an editor working in one language sent, merged into what is stored: a plain value of a
   * localized field goes under that language and the others are kept. List items have no identity:
   * each one is matched with the stored item that looks the same in this language, else by position
   * when the list kept its length.
   */
  public static Object merge(List<Field> fields, Object incoming, Object stored, String locale, SiteContext ctx) {
    if (!(incoming instanceof Map)) return incoming;
    Map<String, Object> before = stored instanceof Map ? map(stored) : Map.of();
    Map<String, Object> out = copy(incoming);
    for (Field f : fields) {
      if (!map(incoming).containsKey(f.name())) continue;
      Object v = map(incoming).get(f.name());
      Object old = at(before, f.name());
      switch (f.type()) {
        case "group" -> out.put(f.name(), merge(f.fields(), v, old, locale, ctx));
        case "list" -> {
          if (!(v instanceof List<?> items)) continue;
          List<?> pool = old instanceof List<?> l ? l : List.of();
          Set<Integer> used = new HashSet<>();
          int[] matches = new int[items.size()];
          for (int k = 0; k < items.size(); k++) {
            matches[k] = -1;
            for (int j = 0; j < pool.size(); j++)
              if (!used.contains(j) && Json.same(forLocale(f.fields(), pool.get(j), locale, ctx), items.get(k))) {
                matches[k] = j;
                used.add(j);
                break;
              }
          }
          boolean sameLength = pool.size() == items.size();
          List<Object> merged = new ArrayList<>();
          for (int k = 0; k < items.size(); k++) {
            int i = matches[k];
            if (i < 0 && sameLength && !used.contains(k)) i = k;
            merged.add(merge(f.fields(), items.get(k), i >= 0 ? pool.get(i) : MISSING, locale, ctx));
          }
          out.put(f.name(), merged);
        }
        case "link" -> {
          if (isLocalized(f, ctx)
              && v instanceof Map<?, ?> m
              && m.containsKey("label")
              && !isLocaleMap(m.get("label"), ctx.locales())) {
            Map<String, Object> label =
                new LinkedHashMap<>(localeMap(old instanceof Map<?, ?> o ? at(o, "label") : MISSING, ctx, LINK_LABEL));
            label.put(locale, m.get("label"));
            Map<String, Object> link = copy(v);
            link.put("label", label);
            out.put(f.name(), link);
          }
        }
        default -> {
          if (isLocalized(f, ctx) && !isLocaleMap(v, ctx.locales())) {
            Map<String, Object> values = new LinkedHashMap<>(localeMap(old, ctx, f));
            values.put(locale, v);
            out.put(f.name(), values);
          }
        }
      }
    }
    return out;
  }
}
