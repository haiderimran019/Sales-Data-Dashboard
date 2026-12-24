import * as duckdb from "@duckdb/duckdb-wasm";
import wasmUrl from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url";
import workerUrl from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";

/** The published warehouse, queried by a full DuckDB running in the browser. Nothing is sent to a server. */

export type Cell = string | number | boolean | null;
export type Column = { name: string; kind: "number" | "date" | "text" };
export type Result = { columns: Column[]; rows: Cell[][]; milliseconds: number };
export type Table = { schema: string; name: string; rows: number; columns: { name: string; type: string }[] };

export const FILES = `${import.meta.env.BASE_URL}warehouse/`;
const DATABASE = "superstore.duckdb";
let connection: Promise<{ db: duckdb.AsyncDuckDB; con: duckdb.AsyncDuckDBConnection }> | undefined;

// How much of the engine has arrived, from 0 to 1. The engine is nearly all of the download.
let loaded = 0;
const watchers = new Set<() => void>();
export const progress = () => loaded;
export function watchProgress(changed: () => void) {
  watchers.add(changed);
  return () => void watchers.delete(changed);
}
function setLoaded(share: number) {
  // Whole percents only, so the page isn't redrawn for every packet.
  const next = Math.min(1, Math.floor(share * 100) / 100);
  if (next === loaded) return;
  loaded = next;
  watchers.forEach((changed) => changed());
}

/** Downloads the engine here rather than in the worker, so progress can be shown. */
async function fetchEngine() {
  setLoaded(0);
  const response = await fetch(wasmUrl);
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  const reader = response.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let bytes = 0;
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    parts.push(next.value);
    bytes += next.value.length;
    // These bytes are already unzipped, so compare with the real file size: Content-Length is the zipped one.
    setLoaded(bytes / __ENGINE_BYTES__);
  }
  setLoaded(1);
  return new Blob(parts, { type: "application/wasm" });
}

async function fetchDatabase() {
  const response = await fetch(FILES + DATABASE);
  // The dev server answers unknown paths with the app's own page, so check the type too.
  if (!response.ok || response.headers.get("content-type")?.includes("text/html"))
    throw new Error("The warehouse file is missing. Run `make all` in warehouse/ and restart the web app.");
  return new Uint8Array(await response.arrayBuffer());
}

async function open() {
  const [file, engine] = await Promise.all([
    fetchDatabase(),
    fetchEngine().catch(() => {
      throw new Error("DuckDB could not be downloaded. Check your connection, then press Run to try again.");
    }),
  ]);
  const engineUrl = URL.createObjectURL(engine);
  const worker = new Worker(workerUrl);
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  try {
    await db.instantiate(engineUrl);
    await db.open({ query: { castBigIntToDouble: true, castDecimalToDouble: true } });
    await db.registerFileBuffer(DATABASE, file);
    const con = await db.connect();
    await con.query(`ATTACH '${DATABASE}' AS warehouse (READ_ONLY)`);
    await con.query("SET search_path = 'memory.main,warehouse.core,warehouse.marts'");
    return { db, con };
  } catch (error) {
    worker.terminate();
    throw error;
  } finally {
    URL.revokeObjectURL(engineUrl);
  }
}

/** Opens the engine once. A failed attempt is forgotten, so the next call tries again. */
export function warehouse() {
  connection ??= open().catch((error) => {
    connection = undefined;
    throw error;
  });
  return connection;
}

function kindOf(type: string): Column["kind"] {
  if (/^(U?Int|Float|Decimal)/.test(type)) return "number";
  return /^(Date|Timestamp)/.test(type) ? "date" : "text";
}

function plain(value: unknown, type: string): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") return Number(value);
  if (/^(Date|Timestamp)/.test(type)) {
    const iso = new Date(Number(value)).toISOString();
    return type.startsWith("Date") ? iso.slice(0, 10) : iso.slice(0, 19).replace("T", " ");
  }
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "string") return value;
  return String(value);
}

export async function run(sql: string): Promise<Result> {
  const { con } = await warehouse();
  const started = performance.now();
  const table = await con.query(sql);
  const milliseconds = performance.now() - started;
  const types = table.schema.fields.map((field) => String(field.type));
  const vectors = types.map((_, i) => table.getChildAt(i));
  return {
    columns: table.schema.fields.map((field, i) => ({ name: field.name, kind: kindOf(types[i]) })),
    rows: Array.from({ length: table.numRows }, (_, r) => vectors.map((vector, i) => plain(vector?.get(r), types[i]))),
    milliseconds,
  };
}

export async function tables(): Promise<Table[]> {
  const { rows } = await run(`
    SELECT c.schema_name, c.table_name, t.estimated_size, c.column_name, c.data_type
    FROM duckdb_columns() c JOIN duckdb_tables() t USING (database_name, schema_name, table_name)
    WHERE c.database_name IN ('warehouse', 'memory') ORDER BY c.database_name, c.schema_name, c.table_name, c.column_index`);
  const found = new Map<string, Table>();
  for (const [schema, name, count, column, type] of rows as [string, string, number, string, string][]) {
    const key = `${schema}.${name}`;
    if (!found.has(key)) found.set(key, { schema, name, rows: count, columns: [] });
    found.get(key)!.columns.push({ name: column, type: type.toLowerCase() });
  }
  return [...found.values()];
}

/** Loads a CSV from the visitor's computer as a table. The file stays in this browser tab. */
export async function addCsv(file: File): Promise<string> {
  const { db, con } = await warehouse();
  const name = (file.name.replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "my_data").replace(/^(\d)/, "t_$1");
  await db.registerFileBuffer("upload.csv", new Uint8Array(await file.arrayBuffer()));
  try {
    await con.query(`CREATE OR REPLACE TABLE memory.main."${name}" AS FROM read_csv('upload.csv', normalize_names = true)`);
  } finally {
    await db.dropFile("upload.csv");
  }
  return name;
}

export function toCsv({ columns, rows }: Result) {
  const quote = (value: Cell) => (value === null ? "" : /[",\n]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : String(value));
  return [columns.map((c) => c.name), ...rows].map((row) => row.map(quote).join(",")).join("\n") + "\n";
}
