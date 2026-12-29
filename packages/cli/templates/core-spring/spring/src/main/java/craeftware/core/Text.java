/*
 * Craeftware core. Do not edit (CLAUDE.md).
 *
 * Small text helpers, the same as the engine's (@craeftware/schema util.ts and fields.ts,
 * @craeftware/api audit.ts), so both sides write the same slugs and log labels.
 */
package craeftware.core;

import java.text.Normalizer;
import java.util.Locale;
import java.util.Map;

public final class Text {
  private Text() {}

  /**
   * A URL-safe slug that keeps letters of every script: accents, Arabic diacritics and the tatweel
   * removed, anything else that isn't a letter or a digit becomes a dash; at most 80 characters.
   */
  public static String slugify(String input) {
    String s = Normalizer.normalize(input == null ? "" : input, Normalizer.Form.NFKD)
        .replaceAll("\\p{M}", "")
        .replace("\u0640", "")
        .toLowerCase(Locale.ROOT)
        .replaceAll("[^\\p{L}\\p{N}]+", "-")
        .replaceAll("^-+|-+$", "");
    int[] cps = s.codePoints().limit(80).toArray();
    return new String(cps, 0, cps.length).replaceAll("-+$", "");
  }

  /** A label (one text, or one per language) in a language, else English, else any. */
  public static String label(Object label, String locale) {
    if (label == null) return "";
    if (label instanceof String s) return s;
    if (label instanceof Map<?, ?> m) {
      Object v = m.get(locale);
      if (v == null) v = m.get("en");
      if (v == null && !m.isEmpty()) v = m.values().iterator().next();
      return v == null ? "" : v.toString();
    }
    return label.toString();
  }

  /** Short plain text for a log label: tags removed, at most {@code max} characters. */
  public static String plain(Object s, int max) {
    Object v = s instanceof Map<?, ?> m ? (m.isEmpty() ? null : m.values().iterator().next()) : s;
    String t = Json.string(v).replaceAll("<[^>]+>", "").strip();
    return t.length() > max ? t.substring(0, max - 1) + "…" : t;
  }

  public static String plain(Object s) {
    return plain(s, 140);
  }
}
