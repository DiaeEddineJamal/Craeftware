/*
 * Craeftware core. Do not edit (CLAUDE.md).
 */
package craeftware.core;

import java.util.Map;

/**
 * A module's service refusing a save, with its own message: the user sees it as it is, in their
 * language, and it is written to the activity log. The Java counterpart of the hooks' HookError
 * (core/HOOKS.md). For example:
 *
 * <pre>
 *   throw new Refusal(Map.of("fr", "Pas d'essai le dimanche.", "en", "No test drives on Sundays."), "day");
 * </pre>
 */
public class Refusal extends RuntimeException {
  private final Map<String, String> messages;
  private final String field;
  private final int status;

  /** One message per language; the field to point at, or null. */
  public Refusal(Map<String, String> messages, String field, int status) {
    super(messages.getOrDefault("en", messages.values().stream().findFirst().orElse("")));
    this.messages = Map.copyOf(messages);
    this.field = field;
    this.status = status;
  }

  public Refusal(Map<String, String> messages, String field) {
    this(messages, field, 400);
  }

  /** One message for every language. */
  public Refusal(String message) {
    this(Map.of("en", message), null, 400);
  }

  /** The message in a language, else the site's default, else English, else any. */
  public String message(String locale, String fallback) {
    if (messages.containsKey(locale)) return messages.get(locale);
    if (messages.containsKey(fallback)) return messages.get(fallback);
    return getMessage();
  }

  public String field() {
    return field;
  }

  public int status() {
    return status;
  }
}
