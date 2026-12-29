/*
 * Craeftware core. Do not edit (CLAUDE.md).
 *
 * What the Java side knows of the site: its languages, and the few texts it writes itself. The
 * Node host passes them at start (CRAEFTWARE_SITE), from the site definition and the engine's
 * message catalogue, so they never drift.
 */
package craeftware.core;

import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

@Component
public class SiteContext {
  private final List<String> locales;
  private final String defaultLocale;
  private final boolean localizeByDefault;
  private final Map<String, String> copySuffix;

  @SuppressWarnings("unchecked")
  public SiteContext(JsonMapper json) {
    String raw = System.getenv("CRAEFTWARE_SITE");
    if (raw == null || raw.isBlank())
      throw new IllegalStateException("CRAEFTWARE_SITE is missing: start this app through the Node host (npm start).");
    Map<String, Object> site = json.readValue(raw, Map.class);
    this.locales = List.copyOf((List<String>) site.get("locales"));
    this.defaultLocale = (String) site.get("defaultLocale");
    this.localizeByDefault = Boolean.TRUE.equals(site.get("localizeByDefault"));
    this.copySuffix = Map.copyOf((Map<String, String>) site.get("copySuffix"));
  }

  /** Codes in the site's order. */
  public List<String> locales() {
    return locales;
  }

  public String defaultLocale() {
    return defaultLocale;
  }

  /** The site-wide default for text, textarea and richtext fields. */
  public boolean localizeByDefault() {
    return localizeByDefault;
  }

  public boolean hasLocale(String code) {
    return locales.contains(code);
  }

  /** "copy", in one language, for duplicated items. */
  public String copySuffix(String locale) {
    return copySuffix.getOrDefault(locale, copySuffix.getOrDefault("en", "copy"));
  }
}
