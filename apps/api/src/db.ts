import pg from "pg";
import { env } from "./config/index.js";

// bigint (int8) comes back as a string by default. Ids and counts are safe as
// JavaScript numbers here, so parse them. Dates come back as "YYYY-MM-DD"
// strings, never as JS Date objects, so no time zone can shift them.
pg.types.setTypeParser(20, (value) => Number(value));
pg.types.setTypeParser(1082, (value) => value);
// OID 1016 is bigint[]. The typings omit it, so the call is cast; the runtime accepts it.
(pg.types.setTypeParser as unknown as (oid: number, fn: (v: string) => unknown) => void)(1016, (value) =>
  value
    .replace(/[{}]/g, "")
    .split(",")
    .filter((s) => s !== "")
    .map(Number),
);

export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  max: env.DATABASE_POOL_MAX,
  options: `-c search_path=${env.DATABASE_SCHEMA}`,
});

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const result = await pool.query<T>(text, params);
  return result.rows;
}

export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
