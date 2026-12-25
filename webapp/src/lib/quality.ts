/** The pipeline's own report on its last run. Written by warehouse/quality.py, never by hand. */

export type QualityFile = { file: string; status: string; rows_read: number; rows_loaded: number; rows_quarantined: number; message: string | null; finished_at: string };
export type QualityTest = { name: string; kind: string; tables: string[]; column: string | null; protects: string; status: string; failures: number };
export type QualityTable = { name: string; layer: string; rows: number; checks: number; passed: number; fixed_columns: boolean };
export type QualityFinding = { title: string; count: number; unit: string; detail: string; example: string; action: string };

export type QualityReport = {
  built_at: string;
  loaded_at: string;
  dbt_version: string;
  summary: { files: number; files_refused: number; rows_read: number; rows_loaded: number; rows_quarantined: number; tests: number; tests_passed: number };
  files: QualityFile[];
  quarantine_reasons: { reason: string; rows: number }[];
  tests: QualityTest[];
  tables: QualityTable[];
  findings: QualityFinding[];
};

/** The report, or null when the warehouse has not been built. */
export async function fetchQuality(signal: AbortSignal): Promise<QualityReport | null> {
  const response = await fetch(`${import.meta.env.BASE_URL}warehouse/quality.json`, { signal });
  // The dev server answers unknown paths with the app's own page, so check the type too.
  if (response.status === 404 || response.headers.get("content-type")?.includes("text/html")) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as QualityReport;
}
