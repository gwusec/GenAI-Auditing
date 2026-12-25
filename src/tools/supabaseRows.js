// Two helpers for the Supabase services.

const PAGE_SIZE = 200;

/**
 * Every row of a query. Supabase returns at most "Max rows" (1,000 by default) per
 * request and says nothing about the rest, so ask page by page until a page comes
 * back empty. A short page isn't the end: the project's limit may be below PAGE_SIZE.
 * @param {() => object} makeQuery builds the query, in a fixed order (end with a unique column)
 * @returns {Promise<object[]>}
 */
export async function fetchAllRows(makeQuery, { pageSize = PAGE_SIZE } = {}) {
  const rows = [];
  for (;;) {
    const { data, error } = await makeQuery().range(rows.length, rows.length + pageSize - 1);
    if (error) throw error;
    if (!data || data.length === 0) return rows;
    rows.push(...data);
  }
}

// PostgREST: unknown column / unknown table / unknown function; Postgres: undefined column / table.
const MISSING_SCHEMA = ['PGRST204', 'PGRST205', 'PGRST202', '42703', '42P01'];

/** Did a request fail because the database is missing a newer migration? */
export const isMissingSchema = (error) => Boolean(error) && MISSING_SCHEMA.includes(error.code);
