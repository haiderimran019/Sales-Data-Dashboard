"""An incremental build must end up exactly where a full rebuild would."""
import csv
import os
import subprocess
import sys
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from ingest.land import land  # noqa: E402
from ingest.load import load_all  # noqa: E402

DBT = Path(sys.executable).parent / "dbt"


def dbt(db: Path, *args):
    r = subprocess.run([str(DBT), *args, "--profiles-dir", ".", "--target-path", str(db.parent / "target"), "--log-path", str(db.parent)],
                       cwd=ROOT / "dbt", env={**os.environ, "WAREHOUSE_DB": str(db)}, capture_output=True, text=True)
    assert r.returncode == 0, r.stdout[-3000:]


def fact(db: Path):
    with duckdb.connect(str(db)) as c:
        return c.execute("SELECT * EXCLUDE (loaded_at) FROM core.fct_order_lines ORDER BY order_line_id").fetchall()


def test_incremental_equals_full_refresh(tmp_path):
    landing, db = tmp_path / "landing", tmp_path / "w.duckdb"
    land(out=landing, until="2017-06")
    load_all(landing, db)
    dbt(db, "build")
    first = fact(db)

    # Later: six new months arrive, and March 2015 is corrected (one line removed, one repriced).
    land(out=landing)
    p = landing / "order_month=2015-03" / "orders.csv"
    rows = list(csv.reader(open(p, encoding="utf-8")))
    removed = int(rows.pop()[rows[0].index("Row ID")])
    rows[1][rows[0].index("Sales")] = "1234.5"
    with open(p, "w", newline="", encoding="utf-8") as f:
        csv.writer(f).writerows(rows)
    status = [r.status for r in load_all(landing, db)]
    assert (status.count("loaded"), status.count("replaced"), status.count("skipped")) == (6, 1, 41)

    dbt(db, "build")
    incremental = fact(db)
    dbt(db, "build", "--full-refresh")
    assert incremental == fact(db)
    assert len(incremental) > len(first)
    assert removed in {r[0] for r in first} and removed not in {r[0] for r in incremental}
