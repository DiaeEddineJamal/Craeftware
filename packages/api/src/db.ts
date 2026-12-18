import pg from 'pg';

/** A small wrapper over a node-postgres pool: parameterised queries only. */
export class Db {
  constructor(
    readonly pool: pg.Pool,
    private readonly ownsPool: boolean,
  ) {}

  static connect(url: string, onIdleError?: (err: Error) => void): Db {
    // TLS is decided by the URL (?sslmode=require); a plain server needs no sslmode.
    const pool = new pg.Pool({
      connectionString: url,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
    // An idle client losing its connection (server restart, network drop) must not crash the API.
    pool.on('error', (err) => onIdleError?.(err));
    return new Db(pool, true);
  }

  /** Run a parameterised query and return its rows. */
  async q<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
    return (await this.pool.query(text, params as any[])).rows as T[];
  }

  async one<T = any>(text: string, params: unknown[] = []): Promise<T | null> {
    return (await this.q<T>(text, params))[0] ?? null;
  }

  /** Run `fn` in a transaction on one client. */
  async tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const out = await fn(client);
      await client.query('COMMIT');
      return out;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  async close() {
    if (this.ownsPool) await this.pool.end();
  }
}
