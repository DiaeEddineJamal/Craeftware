/*
 * FrescoKit core. Do not edit (CLAUDE.md).
 */
package frescokit.core;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * What every module's service is built on: the database (the engine's own tables) and the site's
 * languages. A module's service takes it in its constructor and passes it on.
 */
@Component
public record ModuleKit(JdbcClient jdbc, SiteContext site) {}
