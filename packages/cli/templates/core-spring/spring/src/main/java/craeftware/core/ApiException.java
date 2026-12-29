/*
 * Craeftware core. Do not edit (CLAUDE.md).
 */
package craeftware.core;

import java.util.Map;

/**
 * An error answered with a key of the engine's message catalogue: the engine translates it into
 * the user's language. {@code extra} is sent as it is, such as the field to point at.
 */
public class ApiException extends RuntimeException {
  private final int status;
  private final String key;
  private final Map<String, Object> params;
  private final Map<String, Object> extra;

  public ApiException(int status, String key, Map<String, Object> params, Map<String, Object> extra) {
    super(key);
    this.status = status;
    this.key = key;
    this.params = params == null ? Map.of() : params;
    this.extra = extra == null ? Map.of() : extra;
  }

  public ApiException(int status, String key) {
    this(status, key, null, null);
  }

  public int status() {
    return status;
  }

  public String key() {
    return key;
  }

  public Map<String, Object> params() {
    return params;
  }

  public Map<String, Object> extra() {
    return extra;
  }
}
