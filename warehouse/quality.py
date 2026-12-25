"""Describe the health of the pipeline from what it recorded, for the dashboard's Data quality page.

Everything comes from the run itself: the loader's log (ops.load_log), dbt's own results
(dbt/target/run_results.json and manifest.json) and queries on the finished warehouse. No number is typed here.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import duckdb

TARGET = Path(__file__).resolve().parent / "dbt" / "target"

# Each file's latest attempt. A refused file keeps the rows of its last good version, so count those.
FILES = """
WITH good AS (SELECT * FROM ops.load_log WHERE status <> 'refused'
              QUALIFY row_number() OVER (PARTITION BY source_file ORDER BY finished_at DESC) = 1),
     latest AS (SELECT * FROM ops.load_log QUALIFY row_number() OVER (PARTITION BY source_file ORDER BY finished_at DESC) = 1)
SELECT l.source_file AS file, l.status, coalesce(g.rows_read, 0) AS rows_read, coalesce(g.rows_loaded, 0) AS rows_loaded,
       coalesce(g.rows_quarantined, 0) AS rows_quarantined, l.message, l.finished_at
FROM latest l LEFT JOIN good g USING (source_file) ORDER BY 1"""

QUARANTINE = "SELECT reason, count(*) AS rows FROM (SELECT unnest(reasons) AS reason FROM raw.quarantine) GROUP BY 1 ORDER BY 2 DESC, 1"


class NotReady(Exception):
    """The dbt results are missing, or do not describe the data in the warehouse."""


def utc(moment: datetime) -> str:
    return moment.replace(tzinfo=timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def rows(con: duckdb.DuckDBPyConnection, sql: str) -> list[dict]:
    result = con.execute(sql)
    names = [c[0] for c in result.description]
    return [dict(zip(names, r)) for r in result.fetchall()]


def protects(node: dict, tables: list[str]) -> str:
    """One sentence on what a test guards: its own description, else one written from its settings."""
    if node.get("description"):
        return " ".join(node["description"].split())
    column, meta = node.get("column_name"), node.get("test_metadata") or {}
    kind, settings = meta.get("name"), meta.get("kwargs", {})
    if kind == "not_null":
        return f"{column} is never empty."
    if kind == "unique":
        return f"No two rows share the same {column}."
    if kind == "accepted_values":
        return f"{column} is always one of: {', '.join(map(str, settings['values']))}."
    if kind == "relationships":
        parent = next(t for t in (n.split(".")[-1] for n in node["depends_on"]["nodes"]) if t not in tables)
        return f"Every {column} exists in {parent}, so joins drop no rows."
    return node["name"].replace("_", " ").capitalize() + "."


def dbt_tests(results: dict, manifest: dict) -> list[dict]:
    """Every test in the project, including any the last run left out."""
    outcome = {r["unique_id"]: r for r in results["results"]}
    found = []
    nodes = [n for n in manifest["nodes"].values() if n["resource_type"] == "test"] + list(manifest["unit_tests"].values())
    for node in nodes:
        # A column test belongs to one table. The others belong to every table they read.
        read = [node["attached_node"]] if node.get("attached_node") else node["depends_on"]["nodes"]
        tables = [n.split(".")[-1] for n in read]
        result = outcome.get(node["unique_id"])
        kind = (node.get("test_metadata") or {}).get("name") or ("unit test" if node["resource_type"] == "unit_test" else "custom check")
        found.append({"name": node["name"], "kind": kind.replace("_", " "), "tables": tables, "column": node.get("column_name"),
                      "protects": protects(node, tables), "status": result["status"] if result else "not run",
                      "failures": (result or {}).get("failures") or 0})
    return sorted(found, key=lambda t: (t["status"] == "pass", len(t["tables"]) == 1, t["tables"], t["name"]))


def tables(con: duckdb.DuckDBPyConnection, manifest: dict, tests: list[dict]) -> list[dict]:
    nodes = list(manifest["sources"].values()) + [n for n in manifest["nodes"].values() if n["resource_type"] == "model"]
    order = ["raw", "staging", "core", "marts"]
    found = []
    for n in sorted(nodes, key=lambda n: (order.index(n["schema"]), n["name"])):
        on_it = [t for t in tests if n["name"] in t["tables"]]
        found.append({"name": n["name"], "layer": n["schema"],
                      "rows": con.execute(f"SELECT count(*) FROM {n['schema']}.{n['name']}").fetchone()[0],
                      "checks": len(on_it), "passed": sum(t["status"] == "pass" for t in on_it),
                      "fixed_columns": bool(n.get("config", {}).get("contract", {}).get("enforced"))})
    return found


def findings(con: duckdb.DuckDBPyConnection) -> list[dict]:
    """The problems in the source file that a check for empty cells misses. One with nothing to report is left out."""
    one = lambda sql: rows(con, sql)[0]
    found = []

    twice = rows(con, """SELECT order_id, product_name, sales::DOUBLE AS sales FROM raw.order_lines
                         WHERE row_id::INTEGER NOT IN (SELECT source_row_id FROM staging.stg_order_lines) ORDER BY row_id::INTEGER""")
    if twice:
        first = twice[0]
        found.append({"title": "Order lines counted twice", "count": len(twice), "unit": "lines",
                      "detail": f"Worth ${sum(t['sales'] for t in twice):,.2f}. The same line was exported again under a new row number.",
                      "example": f"Order {first['order_id']}: {first['product_name']}", "action": "The extra copy is removed."})

    reused = one("SELECT count(DISTINCT product_id) AS ids, count(*) AS products FROM core.dim_product WHERE is_reused_id")
    if reused["ids"]:
        shared = one("""SELECT product_id, string_agg(product_name, ' and ' ORDER BY product_name) AS names FROM core.dim_product
                        WHERE is_reused_id GROUP BY 1 ORDER BY 1 LIMIT 1""")
        found.append({"title": "Product ids used for two products", "count": reused["ids"], "unit": "ids",
                      "detail": f"They cover {reused['products']} different products, so grouping by id credits one product with another's sales.",
                      "example": f"{shared['product_id']}: {shared['names']}", "action": "Products are keyed on id and name together."})

    zips = one("""SELECT count(*) AS lines, count(DISTINCT state) AS states, min(postal_code) AS sample FROM raw.order_lines
                  WHERE length(postal_code) < 5""")
    if zips["lines"]:
        found.append({"title": "Zip codes missing their first zero", "count": zips["lines"], "unit": "lines",
                      "detail": f"In {zips['states']} states. A zip code saved as a number loses its first zero.",
                      "example": f"{zips['sample']} should be {zips['sample'].zfill(5)}", "action": "The zero is put back."})

    names = one("""SELECT count(*) AS lines, count(DISTINCT r.product_name) AS names, min(s.product_name) AS sample
                   FROM raw.order_lines r JOIN staging.stg_order_lines s ON s.source_row_id = r.row_id::INTEGER
                   WHERE r.product_name <> s.product_name""")
    if names["lines"]:
        found.append({"title": "Product names with stray spaces", "count": names["names"], "unit": "names",
                      "detail": f"On {names['lines']} lines. Doubled or invisible spaces make an exact search for the name fail.",
                      "example": names["sample"], "action": "Spaces are tidied."})

    places = rows(con, """SELECT postal_code, string_agg(city, ' and ' ORDER BY city) AS cities FROM core.dim_geography
                          GROUP BY 1 HAVING count(*) > 1 ORDER BY 1""")
    if places:
        found.append({"title": "Zip codes that cover two cities", "count": len(places), "unit": "zip codes",
                      "detail": "A zip code alone cannot say which city an order went to.",
                      "example": f"{places[0]['postal_code']}: {places[0]['cities']}", "action": "Places are keyed on zip code, city and state."})
    return found


def report(db: Path, target: Path = TARGET) -> dict:
    try:
        results, manifest = (json.loads((target / f).read_text()) for f in ("run_results.json", "manifest.json"))
    except FileNotFoundError as missing:
        raise NotReady(f"{missing.filename} is missing. Run `make build` first.") from None
    # Other dbt commands overwrite run_results.json with a file that has no test results in it.
    if results["args"].get("which") not in ("build", "test"):
        raise NotReady("The last dbt command did not run the tests. Run `make build` first.")

    with duckdb.connect(str(db), read_only=True) as con:
        files = rows(con, FILES)
        tested = datetime.fromisoformat(results["metadata"]["generated_at"]).replace(tzinfo=None)
        if not files or tested < max(f["finished_at"] for f in files):
            raise NotReady("Files were loaded after the last tests ran, so the results are out of date. Run `make build` first.")
        tests = dbt_tests(results, manifest)
        count = lambda key: sum(f[key] for f in files)
        return {
            "built_at": utc(tested),
            "loaded_at": utc(max(f["finished_at"] for f in files)),
            "dbt_version": results["metadata"]["dbt_version"],
            "summary": {
                "files": len(files), "files_refused": sum(f["status"] == "refused" for f in files),
                "rows_read": count("rows_read"), "rows_loaded": count("rows_loaded"), "rows_quarantined": count("rows_quarantined"),
                "tests": len(tests), "tests_passed": sum(t["status"] == "pass" for t in tests)},
            "files": [{**f, "finished_at": utc(f["finished_at"])} for f in files],
            "quarantine_reasons": rows(con, QUARANTINE),
            "tests": tests,
            "tables": tables(con, manifest, tests),
            "findings": findings(con),
        }
