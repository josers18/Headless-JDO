import type { Pool, QueryResultRow } from "pg";
import { observeBackend } from "@/lib/serverActivity";

export function observedQuery<Row extends QueryResultRow = QueryResultRow>(
  pool: Pool,
  statement: string,
  values?: unknown[],
) {
  return observeBackend(
    "PostgreSQL",
    statement.trim().split(/\s/, 1)[0]!.toUpperCase(),
    { statement },
    () => pool.query<Row>(statement, values),
  );
}
