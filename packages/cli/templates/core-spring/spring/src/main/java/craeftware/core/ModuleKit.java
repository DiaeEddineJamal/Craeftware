/*
 * Craeftware core. Do not edit (CLAUDE.md).
 */
package craeftware.core;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionOperations;

/**
 * What every module's service is built on: the database (the engine's own tables), its transactions
 * and the site's languages. A module's service takes it in its constructor and passes it on.
 */
@Component
public record ModuleKit(JdbcClient jdbc, SiteContext site, TransactionOperations tx) {}
