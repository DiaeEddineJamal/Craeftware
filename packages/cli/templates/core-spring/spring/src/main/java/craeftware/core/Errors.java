/*
 * Craeftware core. Do not edit (CLAUDE.md).
 *
 * Errors in the shape the engine reads: `{ key, params?, ...extra }`, a key of its catalogue that
 * it translates; `{ error, field? }`, a module's own refusal, already in the user's language. A
 * server error is logged here with a reference, and the user gets the reference only.
 */
package craeftware.core;

import jakarta.servlet.http.HttpServletRequest;
import java.sql.SQLException;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ThreadLocalRandom;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

@RestControllerAdvice
public class Errors {
  private static final Logger log = LoggerFactory.getLogger(Errors.class);
  private final SiteContext site;

  public Errors(SiteContext site) {
    this.site = site;
  }

  @ExceptionHandler(ApiException.class)
  public ResponseEntity<Map<String, Object>> api(ApiException e) {
    return keyed(e.status(), e.key(), e.params(), e.extra());
  }

  @ExceptionHandler(Refusal.class)
  public ResponseEntity<Map<String, Object>> refusal(Refusal e, HttpServletRequest req) {
    EngineRequest r = (EngineRequest) req.getAttribute(EngineRequest.ATTRIBUTE);
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("error", e.message(r == null ? site.defaultLocale() : r.lang(), site.defaultLocale()));
    if (e.field() != null) body.put("field", e.field());
    return ResponseEntity.status(e.status()).body(body);
  }

  /** A body that isn't JSON, or an ID that isn't a number (or is too big for one). */
  @ExceptionHandler({HttpMessageNotReadableException.class, MethodArgumentTypeMismatchException.class})
  public ResponseEntity<Map<String, Object>> unreadable() {
    return keyed(400, "bad_request", Map.of(), Map.of());
  }

  /** PostgreSQL refusing a value it was given (a null character, out of range): the caller's mistake. */
  @ExceptionHandler(DataAccessException.class)
  public ResponseEntity<Map<String, Object>> database(DataAccessException e, HttpServletRequest req) {
    for (Throwable t = e; t != null; t = t.getCause())
      if (t instanceof SQLException s && s.getSQLState() != null && s.getSQLState().startsWith("22")) {
        log.warn("[refused {}] {} {}", s.getSQLState(), req.getMethod(), req.getRequestURI());
        return unreadable();
      }
    return server(e, req);
  }

  @ExceptionHandler({NoResourceFoundException.class, HttpRequestMethodNotSupportedException.class})
  public ResponseEntity<Map<String, Object>> notFound() {
    return keyed(404, "not_found", Map.of(), Map.of());
  }

  @ExceptionHandler(Exception.class)
  public ResponseEntity<Map<String, Object>> server(Exception e, HttpServletRequest req) {
    String ref = HexFormat.of().toHexDigits(ThreadLocalRandom.current().nextInt());
    log.error("[error {}] {} {}", ref, req.getMethod(), req.getRequestURI(), e);
    return keyed(500, "server_error", Map.of("ref", ref), Map.of("ref", ref));
  }

  private static ResponseEntity<Map<String, Object>> keyed(
      int status, String key, Map<String, Object> params, Map<String, Object> extra) {
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("key", key);
    if (!params.isEmpty()) body.put("params", params);
    body.putAll(extra);
    return ResponseEntity.status(status).body(body);
  }
}
