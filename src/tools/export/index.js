// Export module entry point. buildStudyExport is the single projection both
// encodings come from, so the CSV and JSON a study downloads always agree.

import { toTidyRows, recruitmentId, TIDY_COLUMNS, OBSERVATION_TYPES, isObservation } from './toTidyRows';
import { toCsv, parseCsv } from './toCsv';
import { summarizeRows } from './summarize';

/**
 * Project a study's conversations once, then serialize to CSV and JSON from the
 * same rows.
 * @param {Array<object>} conversations
 * @param {Array<object>} [sessions] the auditor sessions, for the session rows
 * @returns {{ rows: object[], csv: string, json: string, columns: string[] }}
 */
export function buildStudyExport(conversations, sessions = []) {
  const rows = toTidyRows(conversations, sessions);
  return {
    rows,
    columns: TIDY_COLUMNS,
    csv: toCsv(rows),
    json: JSON.stringify(rows, null, 2),
  };
}

export { toTidyRows, recruitmentId, TIDY_COLUMNS, OBSERVATION_TYPES, isObservation, toCsv, parseCsv, summarizeRows };
export default buildStudyExport;
