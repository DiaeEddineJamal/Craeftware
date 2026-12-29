/*
 * Craeftware core. Do not edit (CLAUDE.md).
 */
package craeftware.core;

import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** What the Node host waits for at start. */
@RestController
public class Ready {
  @GetMapping("/internal/ready")
  public Map<String, Object> ready() {
    return Map.of("ok", true);
  }
}
