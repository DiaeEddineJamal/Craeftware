/*
 * Craeftware core. Do not edit (CLAUDE.md): put the client's logic in custom/modules.
 *
 * The Spring Boot side of the project (DECISIONS.md D72): it serves the modules' collection
 * contract, generated from their specs into core/modules, behind the Node engine, which does the
 * rest (sign-in, team and roles, media, pages, forms, privacy, the back office). The engine starts
 * this app (core/spring.ts) and forwards a module's requests to it with the signed-in user.
 */
package craeftware.core;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication(scanBasePackages = "craeftware")
public class CraeftwareApplication {
  public static void main(String[] args) {
    SpringApplication.run(CraeftwareApplication.class, args);
  }
}
