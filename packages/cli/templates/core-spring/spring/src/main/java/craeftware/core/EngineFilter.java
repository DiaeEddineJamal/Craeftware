/*
 * Craeftware core. Do not edit (CLAUDE.md).
 *
 * Every request must come from the engine: it carries the secret the Node host gave this app at
 * start, compared in constant time. The engine has checked the session; the user it sends is
 * trusted, nothing else is (this app listens on localhost only).
 */
package craeftware.core;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.json.JsonMapper;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class EngineFilter extends OncePerRequestFilter {
  public static final String SECRET = "x-craeftware-secret";
  public static final String USER = "x-craeftware-user";
  public static final String LANG = "x-craeftware-lang";
  public static final String IP = "x-craeftware-ip";

  private final byte[] secret;
  private final JsonMapper json;

  public EngineFilter(JsonMapper json) {
    String s = System.getenv("CRAEFTWARE_SECRET");
    if (s == null || s.length() < 32)
      throw new IllegalStateException("CRAEFTWARE_SECRET is missing: start this app through the Node host (npm start).");
    this.secret = s.getBytes(StandardCharsets.UTF_8);
    this.json = json;
  }

  @Override
  @SuppressWarnings("unchecked")
  protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
      throws ServletException, IOException {
    String given = req.getHeader(SECRET);
    if (given == null || !MessageDigest.isEqual(secret, given.getBytes(StandardCharsets.UTF_8))) {
      refuse(res, 403, "forbidden");
      return;
    }
    String user = req.getHeader(USER);
    if (user != null) {
      try {
        Map<String, Object> u = json.readValue(Base64.getUrlDecoder().decode(user), Map.class);
        EngineUser who = new EngineUser(
            ((Number) u.get("id")).longValue(),
            (String) u.get("email"),
            (String) u.get("name"),
            (String) u.get("role"),
            List.copyOf((List<String>) u.getOrDefault("permissions", List.of())));
        String lang = req.getHeader(LANG);
        String agent = req.getHeader("user-agent");
        req.setAttribute(
            EngineRequest.ATTRIBUTE,
            new EngineRequest(req, who, lang == null ? "en" : lang, req.getHeader(IP), agent == null ? "" : agent));
      } catch (RuntimeException e) {
        refuse(res, 401, "session_expired");
        return;
      }
    }
    chain.doFilter(req, res);
  }

  private void refuse(HttpServletResponse res, int status, String key) throws IOException {
    res.setStatus(status);
    res.setContentType("application/json");
    res.setCharacterEncoding("UTF-8");
    res.getWriter().write(json.writeValueAsString(Map.of("key", key)));
  }
}
