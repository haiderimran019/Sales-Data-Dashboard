import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { keymap } from "@codemirror/view";
import { Prec } from "@codemirror/state";
import { PostgreSQL, sql as sqlLanguage } from "@codemirror/lang-sql";
import { AlertTriangle, Check, ChevronRight, Download, Link2, Play, Table2, Upload } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartCard } from "../components/ChartCard";
import { PageHeader } from "../components/PageHeader";
import examples from "../data/sql-examples.json";
import { classNames, number } from "../lib/utils";
import { addCsv, FILES, progress, run, tables, toCsv, watchProgress, type Cell, type Result, type Table } from "../lib/warehouse";

const SHOWN = 500;
const PLOTTED = 60;
const tick = { fill: "hsl(var(--muted))", fontSize: 11 };
// 2017 is a year, not 2,017.
const show = (value: Cell, column = "") =>
  value === null ? "" : typeof value === "number" ? value.toLocaleString("en-US", { maximumFractionDigits: 4, useGrouping: !/(^|_)year$/i.test(column) }) : String(value);

const isDark = () => document.documentElement.classList.contains("dark");
const watchTheme = (changed: () => void) => {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributeFilter: ["class"] });
  return () => observer.disconnect();
};

/** A label column followed by a number can be drawn: as a line when the labels are dates or months, else as bars. */
function chartOf(result: Result) {
  const y = result.columns.findIndex((c, i) => i > 0 && c.kind === "number");
  if (y < 0 || result.rows.length < 2 || result.rows.length > PLOTTED) return null;
  const labels = result.rows.map((row) => String(row[0]));
  if (new Set(labels).size !== labels.length) return null;
  return {
    isTime: labels.every((label) => /^\d{4}-\d{2}(-\d{2})?$/.test(label)),
    measures: result.columns.map((c, i) => ({ ...c, i })).filter((c) => c.i > 0 && c.kind === "number"),
  };
}

export function SqlPage() {
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(() => params.get("q") ?? examples[0].sql);
  const [schema, setSchema] = useState<Table[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "opening" | "running">("opening");
  const [measure, setMeasure] = useState(0);
  const [copied, setCopied] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const latest = useRef(text);
  latest.current = text;
  const loaded = Math.round(useSyncExternalStore(watchProgress, progress) * 100);
  const downloading = busy !== "" && !schema.length && loaded < 100;
  const dark = useSyncExternalStore(watchTheme, isDark);

  const execute = useCallback(async (query: string) => {
    if (!query.trim()) return;
    setBusy("running");
    setError("");
    try {
      const next = await run(query);
      setResult(next);
      setMeasure(0);
      setSchema(await tables());
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy("");
    }
  }, []);

  useEffect(() => {
    tables().then((found) => {
      setSchema(found);
      void execute(latest.current);
    }).catch((problem: Error) => {
      setError(problem.message);
      setBusy("");
    });
  }, [execute]);

  const extensions = useMemo(() => [
    sqlLanguage({
      dialect: PostgreSQL,
      upperCaseKeywords: true,
      schema: Object.fromEntries(schema.map((t) => [`${t.schema}.${t.name}`, t.columns.map((c) => c.name)])),
    }),
    Prec.highest(keymap.of([{ key: "Mod-Enter", run: () => (void execute(latest.current), true) }])),
  ], [schema, execute]);

  const load = (query: string) => {
    setText(query);
    void execute(query);
  };

  const share = async () => {
    setParams({ q: text }, { replace: true });
    const link = `${location.origin}${location.pathname}#/sql?${new URLSearchParams({ q: text })}`;
    await navigator.clipboard.writeText(link).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const download = () => {
    if (!result) return;
    const url = URL.createObjectURL(new Blob([toCsv(result)], { type: "text/csv" }));
    Object.assign(document.createElement("a"), { href: url, download: "query-result.csv" }).click();
    URL.revokeObjectURL(url);
  };

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (!chosen) return;
    setBusy("running");
    setError("");
    try {
      load(`SELECT *\nFROM ${await addCsv(chosen)}\nLIMIT 100`);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
      setBusy("");
    }
  };

  const chart = useMemo(() => (result ? chartOf(result) : null), [result]);
  const drawn = chart?.measures[Math.min(measure, chart.measures.length - 1)];
  const points = useMemo(() => (chart && drawn && result ? result.rows.map((row) => ({ label: String(row[0]), value: row[drawn.i] })) : []), [chart, drawn, result]);

  return (
    <div>
      <PageHeader
        eyebrow="Workspace"
        title="Query the warehouse"
        description="Write SQL against the same tables the pipeline builds. A full DuckDB runs in this tab, so nothing is sent to a server."
        action={
          <>
            <input ref={file} type="file" accept=".csv,text/csv" className="sr-only" onChange={upload} aria-label="Add a CSV as a table" />
            <button type="button" className="secondary-button" onClick={() => file.current?.click()} disabled={busy !== ""}>
              <Upload size={15} /> Add your own CSV
            </button>
          </>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-5">
          <section className="rounded-xl border border-line bg-surface shadow-card">
            <div className="overflow-hidden rounded-t-xl border-b border-line text-sm">
              <CodeMirror value={text} onChange={setText} extensions={extensions} theme={dark ? "dark" : "light"} minHeight="190px" maxHeight="420px" aria-label="SQL query" basicSetup={{ foldGutter: false, highlightActiveLine: false }} />
            </div>
            <div className="flex flex-wrap items-center gap-2 p-3">
              <button type="button" className="primary-button" onClick={() => void execute(text)} disabled={busy !== ""}>
                <Play size={14} /> Run
              </button>
              <button type="button" className="secondary-button" onClick={() => void share()}>
                {copied ? <Check size={14} /> : <Link2 size={14} />} {copied ? "Link copied" : "Copy link"}
              </button>
              <button type="button" className="secondary-button" onClick={download} disabled={!result?.rows.length}>
                <Download size={14} /> Download CSV
              </button>
              <p className="ml-auto text-xs text-muted" role="status">
                {downloading ? "" : busy === "opening" ? "Starting DuckDB…" : busy === "running" ? "Running…" : result ? `${number(result.rows.length)} ${result.rows.length === 1 ? "row" : "rows"} in ${Math.max(1, Math.round(result.milliseconds))} ms` : ""}
              </p>
            </div>
            {downloading && (
              <div className="border-t border-line px-4 py-3">
                <div className="flex justify-between gap-3 text-xs text-muted">
                  <span id="engine-download">Downloading DuckDB, about 8 MB. Later visits are faster.</span>
                  <span className="tabular-nums">{loaded}%</span>
                </div>
                <div role="progressbar" aria-labelledby="engine-download" aria-valuemin={0} aria-valuemax={100} aria-valuenow={loaded} className="mt-2 h-1.5 overflow-hidden rounded-full bg-line">
                  <div className="h-full rounded-full bg-brand" style={{ width: `${loaded}%` }} />
                </div>
              </div>
            )}
          </section>

          {error && (
            <div role="alert" className="flex gap-3 rounded-xl border border-negative/40 bg-negative/5 p-4 text-sm">
              <AlertTriangle size={17} className="mt-0.5 shrink-0 text-negative" />
              <pre className="min-w-0 overflow-x-auto whitespace-pre-wrap font-mono text-xs leading-5">{error}</pre>
            </div>
          )}

          {chart && drawn && !error && (
            <ChartCard
              title={`${drawn.name} by ${result!.columns[0].name}`}
              action={chart.measures.length > 1 && (
                <select className="control" aria-label="Column to draw" value={measure} onChange={(event) => setMeasure(Number(event.target.value))}>
                  {chart.measures.map((m, i) => <option key={m.i} value={i}>{m.name}</option>)}
                </select>
              )}
            >
              <div style={{ height: chart.isTime ? 260 : Math.max(180, points.length * 26 + 40) }}>
                <ResponsiveContainer width="100%" height="100%">
                  {chart.isTime ? (
                    <LineChart data={points}>
                      <CartesianGrid stroke="hsl(var(--line))" vertical={false} />
                      <XAxis dataKey="label" minTickGap={30} tick={tick} axisLine={false} tickLine={false} />
                      <YAxis tick={tick} axisLine={false} tickLine={false} width={64} tickFormatter={(v: number) => v.toLocaleString("en-US", { notation: "compact" })} />
                      <Tooltip formatter={(value) => [show(value as Cell), drawn.name]} contentStyle={{ background: "hsl(var(--surface))", borderColor: "hsl(var(--line))", borderRadius: 8 }} />
                      <Line dataKey="value" stroke="hsl(var(--brand))" strokeWidth={2} dot={false} isAnimationActive={false} />
                    </LineChart>
                  ) : (
                    <BarChart data={points} layout="vertical" margin={{ left: 4, right: 16 }}>
                      <CartesianGrid stroke="hsl(var(--line))" horizontal={false} />
                      <XAxis type="number" tick={tick} axisLine={false} tickLine={false} tickFormatter={(v: number) => v.toLocaleString("en-US", { notation: "compact" })} />
                      <YAxis type="category" dataKey="label" width={150} interval={0} tick={tick} axisLine={false} tickLine={false} tickFormatter={(v: string) => (v.length > 22 ? `${v.slice(0, 21)}…` : v)} />
                      <Tooltip cursor={{ fill: "hsl(var(--line) / .4)" }} formatter={(value) => [show(value as Cell), drawn.name]} contentStyle={{ background: "hsl(var(--surface))", borderColor: "hsl(var(--line))", borderRadius: 8 }} />
                      <Bar dataKey="value" fill="hsl(var(--brand))" maxBarSize={16} radius={[0, 4, 4, 0]} isAnimationActive={false} />
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
            </ChartCard>
          )}

          {result && !error && (
            <section className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
              <div className="max-h-[480px] overflow-auto" tabIndex={0} role="region" aria-label="Query result">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-surface text-xs text-muted">
                    <tr>{result.columns.map((c, i) => <th key={i} className={classNames("whitespace-nowrap border-b border-line px-4 py-2.5 font-medium", c.kind === "number" && "text-right")}>{c.name}</th>)}</tr>
                  </thead>
                  <tbody>
                    {result.rows.slice(0, SHOWN).map((row, r) => (
                      <tr key={r} className="border-b border-line/60 last:border-0">
                        {row.map((value, i) => <td key={i} className={classNames("max-w-xs truncate whitespace-nowrap px-4 py-2", result.columns[i].kind === "number" && "text-right tabular-nums")} title={show(value, result.columns[i].name)}>{show(value, result.columns[i].name)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!result.rows.length && <p className="p-6 text-sm text-muted">The query ran and returned no rows.</p>}
              </div>
              {result.rows.length > SHOWN && <p className="border-t border-line px-4 py-2.5 text-xs text-muted">Showing the first {SHOWN} rows. The download has all {number(result.rows.length)}.</p>}
            </section>
          )}
        </div>

        <aside className="space-y-5">
          <section className="rounded-xl border border-line bg-surface p-4 shadow-card">
            <h2 className="text-base font-semibold">Questions to start from</h2>
            <div className="mt-2 space-y-0.5">
              {examples.map((example) => (
                <button key={example.title} type="button" disabled={busy !== ""} onClick={() => load(example.sql)} className={classNames("block w-full rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-brand/10 hover:text-brand", example.sql === text && "bg-brand/10 text-brand")}>
                  {example.title}
                </button>
              ))}
            </div>
          </section>
          <section className="rounded-xl border border-line bg-surface p-4 shadow-card">
            <h2 className="text-base font-semibold">Tables</h2>
            <div className="mt-2">
              {schema.map((t) => (
                <details key={`${t.schema}.${t.name}`} className="group border-b border-line/60 py-2 text-sm last:border-0">
                  <summary className="flex cursor-pointer list-none items-center gap-2">
                    <ChevronRight size={14} className="shrink-0 text-muted transition-transform group-open:rotate-90" />
                    <span className="min-w-0 flex-1 truncate" title={`${t.schema}.${t.name}`}>{t.name}</span>
                    <span className="text-xs tabular-nums text-muted">{number(t.rows)}</span>
                  </summary>
                  <ul className="mt-2 space-y-1 pl-6 text-xs">
                    {t.columns.map((c) => <li key={c.name} className="flex justify-between gap-3"><span className="truncate">{c.name}</span><span className="shrink-0 text-muted">{c.type}</span></li>)}
                  </ul>
                  <button type="button" className="mt-2 flex items-center gap-1.5 pl-6 text-xs font-medium text-brand hover:underline" onClick={() => load(`SELECT *\nFROM ${t.schema}.${t.name}\nLIMIT 100`)}>
                    <Table2 size={12} /> Show rows
                  </button>
                </details>
              ))}
            </div>
            <p className="mt-3 text-xs leading-5 text-muted">
              Use it elsewhere: <a className="text-brand underline" href={`${FILES}superstore.duckdb`} download>DuckDB file</a>, or read any table by URL as Parquet. <a className="text-brand underline" href={FILES}>Column docs and lineage</a>
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
