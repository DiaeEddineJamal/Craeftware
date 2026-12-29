/*
 * Craeftware core. Do not edit (CLAUDE.md).
 */
package craeftware.core;

import java.util.List;

/** The signed-in user, as the engine checked them (it loads their role and permissions afresh). */
public record EngineUser(long id, String email, String name, String role, List<String> permissions) {
  public static final String SUPERADMIN = "superadmin";

  /** Whether the user has a permission key, such as {@code collection:test-drives}. */
  public boolean can(String permission) {
    return SUPERADMIN.equals(role) || (permissions != null && permissions.contains(permission));
  }
}
