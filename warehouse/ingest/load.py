"""Load landed files into raw.order_lines, safely enough to run twice.

For each file, in one transaction:
  1. Hash it. Same name and hash as last time: skip. This makes a re-run a no-op.
  2. Check the header against the contract. A missing column refuses the whole file.
  3. Check every row. Bad rows go to raw.quarantine with the reasons, and good rows carry on.
  4. If more than MAX_BAD_SHARE of the rows are bad, refuse the file: that is a broken export,
     not a few typos, and the last good version should stay in place.
  5. Replace everything previously loaded from that file, then write the result to ops.load_log.

A crash part-way rolls the file back, so the warehouse never holds half a file. Values are stored as
text: typing happens in dbt, where it is tested.

Usage: python -m ingest.load [--landing landing] [--db warehouse.duckdb]
Exit code is 1 if any file was refused, so a scheduler notices.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import sys
from dataclasses import dataclass
from datetime import date, datetime, timezone
from pathlib import Path

import duckdb

HERE = Path(__file__).resolve().parent.parent
LANDING, DB = HERE / "landing", HERE / "warehouse.duckdb"
MAX_BAD_SHARE = 0.05

CONTRACT = ["Row ID", "Order ID", "Order Date", "Ship Date", "Ship Mode", "Customer ID", "Customer Name",
            "Segment", "Country", "City", "State", "Postal Code", "Region", "Product ID", "Category",
            "Sub-Category", "Product Name", "Sales", "Quantity", "Discount", "Profit"]
COLUMNS = [c.lower().replace(" ", "_").replace("-", "_") for c in CONTRACT]

DDL = f"""
CREATE SCHEMA IF NOT EXISTS raw;
CREATE SCHEMA IF NOT EXISTS ops;
CREATE TABLE IF NOT EXISTS raw.order_lines (
    {", ".join(f"{c} VARCHAR" for c in COLUMNS)},
    _source_file VARCHAR NOT NULL, _source_row INTEGER NOT NULL, _loaded_at TIMESTAMP NOT NULL);
CREATE TABLE IF NOT EXISTS raw.quarantine (
    source_file VARCHAR NOT NULL, source_row INTEGER NOT NULL, reasons VARCHAR[] NOT NULL,
    payload JSON NOT NULL, loaded_at TIMESTAMP NOT NULL);
CREATE TABLE IF NOT EXISTS ops.load_log (
    source_file VARCHAR NOT NULL, sha256 VARCHAR NOT NULL, status VARCHAR NOT NULL,
    rows_read INTEGER, rows_loaded INTEGER, rows_quarantined INTEGER, message VARCHAR,
    finished_at TIMESTAMP NOT NULL);
"""


@dataclass
class Result:
    source_file: str
    status: str            # loaded | replaced | skipped | refused
    rows_read: int = 0
    rows_loaded: int = 0
    rows_quarantined: int = 0
    message: str | None = None


def problems(row: dict[str, str]) -> list[str]:
    """Every reason this row can't be trusted. An empty list means it is fine."""
    out = [f"{c} is empty" for c in ("order_id", "customer_id", "product_id", "order_date") if not row[c].strip()]
    dates = {}
    for c in ("order_date", "ship_date"):
        try:
            dates[c] = date.fromisoformat(row[c])
        except ValueError:
            out.append(f"{c} is not a date")
    if len(dates) == 2 and dates["ship_date"] < dates["order_date"]:
        out.append("shipped before it was ordered")
    nums = {}
    for c in ("sales", "quantity", "discount", "profit"):
        try:
            nums[c] = float(row[c])
        except ValueError:
            out.append(f"{c} is not a number")
    if nums.get("sales", 0) < 0:
        out.append("sales is negative")
    if "quantity" in nums and (nums["quantity"] <= 0 or nums["quantity"] % 1):
        out.append("quantity is not a positive whole number")
    if not 0 <= nums.get("discount", 0) <= 1:
        out.append("discount is outside 0 to 1")
    return out


def load_file(con: duckdb.DuckDBPyConnection, path: Path, name: str) -> Result:
    blob = path.read_bytes()
    sha = hashlib.sha256(blob).hexdigest()
    last = con.execute("""SELECT sha256 FROM ops.load_log WHERE source_file = ? AND status IN ('loaded', 'replaced')
                          ORDER BY finished_at DESC LIMIT 1""", [name]).fetchone()
    if last and last[0] == sha:
        return Result(name, "skipped")

    now = datetime.now(timezone.utc).replace(tzinfo=None)

    def refuse(message: str, read: int = 0, bad: int = 0) -> Result:
        r = Result(name, "refused", read, 0, bad, message)
        con.execute("INSERT INTO ops.load_log VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    [name, sha, r.status, read, 0, bad, message, now])
        return r

    lines = list(csv.reader(blob.decode("utf-8-sig").splitlines()))
    header = [h.lstrip("\ufeff") for h in lines[0]] if lines else []
    missing = [c for c in CONTRACT if c not in header]
    if missing:
        return refuse("missing columns: " + ", ".join(missing))
    if len(lines) == 1:
        return refuse("no rows")      # an empty delivery should not wipe a month that loaded before

    at = [header.index(c) for c in CONTRACT]
    good, bad = [], []
    for n, line in enumerate(lines[1:], start=2):
        if len(line) != len(header):
            bad.append((name, n, ["wrong number of fields"], json.dumps(line), now))
            continue
        row = dict(zip(COLUMNS, (line[i] for i in at)))
        if why := problems(row):
            bad.append((name, n, why, json.dumps(row), now))
        else:
            good.append((*row.values(), name, n, now))
    read = len(lines) - 1
    if read and len(bad) / read > MAX_BAD_SHARE:
        return refuse(f"{len(bad)} of {read} rows failed checks, for example: {', '.join(bad[0][2])}", read, len(bad))

    con.execute("BEGIN")
    try:
        con.execute("DELETE FROM raw.order_lines WHERE _source_file = ?", [name])
        con.execute("DELETE FROM raw.quarantine WHERE source_file = ?", [name])
        if good:
            con.executemany(f"INSERT INTO raw.order_lines VALUES ({', '.join('?' * len(good[0]))})", good)
        if bad:
            con.executemany("INSERT INTO raw.quarantine VALUES (?, ?, ?, ?, ?)", bad)
        r = Result(name, "replaced" if last else "loaded", read, len(good), len(bad))
        con.execute("INSERT INTO ops.load_log VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    [name, sha, r.status, read, r.rows_loaded, r.rows_quarantined, None, now])
        con.execute("COMMIT")
    except Exception:
        con.execute("ROLLBACK")
        raise
    return r


def load_all(landing: Path = LANDING, db: Path = DB) -> list[Result]:
    with duckdb.connect(str(db)) as con:
        con.execute(DDL)
        return [load_file(con, p, p.relative_to(landing).as_posix()) for p in sorted(landing.glob("*/*.csv"))]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--landing", type=Path, default=LANDING)
    ap.add_argument("--db", type=Path, default=DB)
    a = ap.parse_args()
    results = load_all(a.landing, a.db)
    counts = {s: sum(r.status == s for r in results) for s in ("loaded", "replaced", "skipped", "refused")}
    print(f"{len(results)} files: " + ", ".join(f"{v} {k}" for k, v in counts.items())
          + f". {sum(r.rows_loaded for r in results):,} rows loaded, {sum(r.rows_quarantined for r in results)} quarantined.")
    for r in results:
        if r.status == "refused":
            print(f"REFUSED {r.source_file}: {r.message}", file=sys.stderr)
    return int(counts["refused"] > 0)


if __name__ == "__main__":
    sys.exit(main())
