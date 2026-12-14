import { sql, type AnyColumn, type SQL } from "drizzle-orm";

/**
 * A column reference that always keeps its table name.
 *
 * In a select from a single table (no joins), Drizzle writes the columns used directly inside a
 * `sql` field without their table name — so in a sub-select such as
 *   sql`(select count(*) from ${items} where ${items.receiptId} = ${receipts.id})`
 * `"id"` silently binds to the sub-select's own table. Wrapping a column in a nested fragment
 * keeps it qualified ("stock_receipts"."id"). Use `col()` for every column in sub-selects.
 */
export function col(column: AnyColumn): SQL {
  return sql`${column}`;
}
