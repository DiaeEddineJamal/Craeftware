/*
 * Craeftware core. Do not edit (CLAUDE.md).
 */
package craeftware.core;

import jakarta.servlet.http.HttpServletRequest;

/**
 * One request forwarded by the engine: who sent it (checked by the engine), the language of its
 * messages, and where it came from (for the activity log). Read it with {@code EngineRequest.of}.
 */
public record EngineRequest(HttpServletRequest http, EngineUser user, String lang, String ip, String userAgent) {
  static final String ATTRIBUTE = EngineRequest.class.getName();

  public static EngineRequest of(HttpServletRequest http) {
    EngineRequest r = (EngineRequest) http.getAttribute(ATTRIBUTE);
    if (r == null) throw new ApiException(401, "session_expired");
    return r;
  }

  /** The request, refused with 403 unless the user has the permission. */
  public EngineRequest require(String permission) {
    if (!user.can(permission)) throw new ApiException(403, "forbidden");
    return this;
  }

  /** A query parameter, or null. */
  public String param(String name) {
    return http.getParameter(name);
  }
}
