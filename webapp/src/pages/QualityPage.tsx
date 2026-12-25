import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, CircleDashed, XCircle } from "lucide-react";
import { ChartCard } from "../components/ChartCard";
import { EmptyState, LoadingState } from "../components/EmptyState";
import { KpiCard } from "../components/KpiCard";
import { PageHeader } from "../components/PageHeader";
import { fetchQuality, type QualityReport, type QualityTest } from "../lib/quality";
import { classNames, number } from "../lib/utils";

const moment = (iso: string) =>
  `${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format(new Date(iso))} UTC`;

// Files are named order_month=2014-01/orders.csv.
const monthOf = (file: string) => file.match(/\d{4}-\d{2}/)?.[0] ?? file;

export function QualityPage() {
  const [report, setReport] = useState<QualityReport | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "failed">("loading");
  const [table, setTable] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetchQuality(controller.signal)
      .then((found) => {
        setReport(found);
        setState(found ? "ready" : "missing");
      })
      .catch(() => {
        if (!controller.signal.aborted) setState("failed");
      });
    return () => controller.abort();
  }, []);

  const tests = useMemo(() => (report?.tests ?? []).filter((test) => !table || test.tables.includes(table)), [report, table]);

  if (state === "loading") return <LoadingState message="Loading the quality report…" />;

  return <>
    <PageHeader
      eyebrow="Workspace"
      title="Data quality"
      description="What the pipeline loaded, checked and fixed the last time it ran. Every figure here is written by the run itself, not typed in."
      action={report && <p className="text-xs leading-5 text-muted">Checked {moment(report.built_at)}<br />with dbt {report.dbt_version}</p>}
    />
    {!report ? (
      <EmptyState
        title={state === "failed" ? "The quality report could not be loaded" : "No quality report yet"}
        message={state === "failed" ? "Check your connection, then reload the page." : "The report is written when the warehouse is built. Run make all in the warehouse folder, then restart the web app."}
      />
    ) : <Report report={report} tests={tests} table={table} setTable={setTable} />}
  </>;
}

function Report({ report, tests, table, setTable }: { report: QualityReport; tests: QualityTest[]; table: string; setTable: (table: string) => void }) {
  const { summary } = report;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Checks passed" value={`${summary.tests_passed} of ${summary.tests}`} detail="a failed check stops the build" emphasis={summary.tests_passed === summary.tests ? "positive" : "default"} />
        <KpiCard label="Files loaded" value={number(summary.files - summary.files_refused)} detail={summary.files_refused ? `${summary.files_refused} refused` : "one per month, none refused"} />
        <KpiCard label="Rows loaded" value={number(summary.rows_loaded)} detail={`of ${number(summary.rows_read)} read`} />
        <KpiCard label="Rows quarantined" value={number(summary.rows_quarantined)} detail="bad rows kept apart, with a reason" />
      </div>

      {report.quarantine_reasons.length > 0 && (
        <ChartCard title="Why rows were quarantined" description="A row can fail for more than one reason.">
          <ul className="space-y-2 text-sm">{report.quarantine_reasons.map((item) => <li key={item.reason} className="flex justify-between gap-4"><span>{item.reason}</span><span className="tabular-nums text-muted">{number(item.rows)}</span></li>)}</ul>
        </ChartCard>
      )}

      <ChartCard title="Problems found in the source file" description="These got past the row by row checks. The pipeline looks for them separately and fixes each one.">
        <ul className="divide-y divide-line/60">
          {report.findings.map((finding) => (
            <li key={finding.title} className="grid gap-x-6 gap-y-1 py-4 first:pt-0 last:pb-0 sm:grid-cols-[7rem_1fr]">
              <p className="text-2xl font-semibold tabular-nums tracking-tight">{number(finding.count)} <span className="text-xs font-normal tracking-normal text-muted">{finding.count === 1 ? finding.unit.replace(/s$/, "") : finding.unit}</span></p>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold">{finding.title}</h3>
                <p className="mt-1 text-sm leading-6 text-muted">{finding.detail} <span className="text-ink">{finding.action}</span></p>
                <p className="mt-1 break-words text-xs leading-5 text-muted">Example: {finding.example}</p>
              </div>
            </li>
          ))}
        </ul>
        {!report.findings.length && <p className="text-sm text-muted">None in this run.</p>}
      </ChartCard>

      <div className="grid items-start gap-4 xl:grid-cols-[1.5fr_1fr]">
        <ChartCard title="Tables" description="Rows and checks per table, in the order they are built.">
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tables">
            <table className="data-table">
              <thead><tr><th>Table</th><th className="text-right">Checks</th><th className="pl-5 text-right">Rows</th><th className="pl-5">Layer</th><th className="whitespace-nowrap pl-5">Fixed columns</th></tr></thead>
              <tbody>{report.tables.map((row) => (
                <tr key={`${row.layer}.${row.name}`}>
                  <td className="pr-5 font-medium">{row.name}</td>
                  <td className={classNames("whitespace-nowrap text-right tabular-nums", row.passed < row.checks && "font-semibold text-negative")}>{row.checks ? `${row.passed} of ${row.checks}` : "none"}</td>
                  <td className="pl-5 text-right tabular-nums">{number(row.rows)}</td>
                  <td className="pl-5 text-muted">{row.layer}</td>
                  <td className="pl-5">{row.fixed_columns ? "Yes" : <span className="text-muted">No</span>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="mt-4 text-xs leading-5 text-muted">Fixed columns: the build stops if a column name or type changes. A check that compares several tables is counted on each of them.</p>
        </ChartCard>

        <ChartCard title="Files" description={`Last loaded ${moment(report.loaded_at)}.`}>
          <div className="max-h-[640px] overflow-auto" tabIndex={0} role="region" aria-label="Files">
            <table className="data-table">
              <thead className="sticky top-0 bg-surface"><tr><th>Month</th><th className="text-right">Read</th><th className="text-right">Loaded</th><th className="text-right">Bad</th><th className="pl-5">Result</th></tr></thead>
              <tbody>{report.files.map((row) => (
                <tr key={row.file} title={row.message ?? row.file}>
                  <td className="font-medium">{monthOf(row.file)}</td>
                  <td className="text-right tabular-nums">{number(row.rows_read)}</td>
                  <td className="text-right tabular-nums">{number(row.rows_loaded)}</td>
                  <td className="text-right tabular-nums">{number(row.rows_quarantined)}</td>
                  <td className={classNames("pl-5 capitalize", row.status === "refused" ? "font-semibold text-negative" : "text-muted")}>{row.status}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </ChartCard>
      </div>

      <ChartCard
        title="Every check, and what it protects"
        description={`${number(tests.length)} ${tests.length === 1 ? "check" : "checks"}${table ? ` on ${table}` : ""}.`}
        action={(
          <select className="control" aria-label="Show checks for" value={table} onChange={(event) => setTable(event.target.value)}>
            <option value="">All tables</option>
            {report.tables.filter((row) => row.checks).map((row) => <option key={row.name} value={row.name}>{row.name}</option>)}
          </select>
        )}
      >
        <ul className="grid gap-x-8 lg:grid-cols-2">
          {tests.map((test) => (
            <li key={test.name} className="flex gap-3 border-b border-line/60 py-3" title={test.name}>
              <Status test={test} />
              <div className="min-w-0">
                <p className="break-words text-sm leading-6">{test.protects}</p>
                <p className="break-words text-xs leading-5 text-muted">{test.tables.join(", ")} · {test.kind}{test.status !== "pass" && ` · ${test.status}${test.failures ? `, ${number(test.failures)} rows` : ""}`}</p>
              </div>
            </li>
          ))}
        </ul>
      </ChartCard>
    </div>
  );
}

function Status({ test }: { test: QualityTest }) {
  if (test.status === "pass") return <CheckCircle2 size={17} className="mt-1 shrink-0 text-positive" aria-label="Passed" />;
  if (test.status === "not run") return <CircleDashed size={17} className="mt-1 shrink-0 text-muted" aria-label="Not run" />;
  return <XCircle size={17} className="mt-1 shrink-0 text-negative" aria-label="Did not pass" />;
}
