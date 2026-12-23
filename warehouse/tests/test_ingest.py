"""The loader's promises, one test each."""
import csv
import sys
from pathlib import Path

import duckdb
import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from ingest import load as L  # noqa: E402
from ingest.land import land  # noqa: E402

GOOD = dict(zip(L.CONTRACT, ["1", "O1", "2017-01-02", "2017-01-04", "First Class", "C1", "Ann Lee", "Consumer", "US", "Boston",
                             "Massachusetts", "2108", "East", "P1", "Office Supplies", "Paper", "Plain, paper", "10.5", "2", "0.1", "3"]))


def write(landing: Path, rows: list[dict], month="2017-01", header=L.CONTRACT):
    p = landing / f"order_month={month}" / "orders.csv"
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, "w", newline="") as f:
        w = csv.DictWriter(f, header, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


def many(n, **changes):
    return [{**GOOD, "Row ID": str(i)} | (changes if i == 0 else {}) for i in range(n)]


def q(db, sql):
    with duckdb.connect(str(db)) as c:
        return c.execute(sql).fetchall()


@pytest.fixture
def env(tmp_path):
    return tmp_path / "landing", tmp_path / "w.duckdb"


def test_running_twice_changes_nothing(env):
    landing, db = env
    write(landing, many(30))
    assert [r.status for r in L.load_all(*env)] == ["loaded"]
    before = q(db, "SELECT * FROM raw.order_lines ORDER BY ALL")
    assert [r.status for r in L.load_all(*env)] == ["skipped"]
    assert q(db, "SELECT * FROM raw.order_lines ORDER BY ALL") == before


def test_corrected_file_replaces_the_old_rows(env):
    landing, db = env
    write(landing, many(30))
    L.load_all(*env)
    write(landing, many(29, Sales="99"))
    assert L.load_all(*env)[0].status == "replaced"
    assert q(db, "SELECT count(*), max(sales::double) FROM raw.order_lines") == [(29, 99.0)]


@pytest.mark.parametrize("change, reason", [
    ({"Order Date": "02/01/2017"}, "order_date is not a date"),
    ({"Ship Date": "2017-01-01"}, "shipped before it was ordered"),
    ({"Quantity": "0"}, "quantity is not a positive whole number"),
    ({"Quantity": "1.5"}, "quantity is not a positive whole number"),
    ({"Discount": "20"}, "discount is outside 0 to 1"),
    ({"Sales": "ten"}, "sales is not a number"),
    ({"Customer ID": " "}, "customer_id is empty"),
])
def test_bad_row_is_quarantined_with_a_reason_and_the_rest_load(env, change, reason):
    landing, db = env
    write(landing, many(30, **change))
    r = L.load_all(*env)[0]
    assert (r.rows_loaded, r.rows_quarantined) == (29, 1)
    assert q(db, "SELECT source_row, reasons FROM raw.quarantine") == [(2, [reason])]


def test_mostly_broken_file_is_refused_and_the_good_version_stays(env):
    landing, db = env
    write(landing, many(30))
    L.load_all(*env)
    write(landing, [{**r, "Sales": "?"} for r in many(30)])
    assert L.load_all(*env)[0].status == "refused"
    assert q(db, "SELECT count(*) FROM raw.order_lines") == [(30,)]
    assert L.load_all(*env)[0].status == "refused"          # and it keeps complaining until it is fixed


def test_missing_column_refuses_the_file(env):
    landing, db = env
    write(landing, many(30), header=[c for c in L.CONTRACT if c != "Profit"])
    r = L.load_all(*env)[0]
    assert (r.status, r.message) == ("refused", "missing columns: Profit")


def test_empty_file_does_not_wipe_a_month(env):
    landing, db = env
    write(landing, many(30))
    L.load_all(*env)
    write(landing, [])
    assert L.load_all(*env)[0].status == "refused"
    assert q(db, "SELECT count(*) FROM raw.order_lines") == [(30,)]


def test_crash_part_way_leaves_the_old_data(env, monkeypatch):
    landing, db = env
    write(landing, many(30))
    L.load_all(*env)
    write(landing, many(40, Sales="ten"))
    real = L.json.dumps
    monkeypatch.setattr(L.json, "dumps", lambda x: "not json")   # makes the quarantine insert fail
    with pytest.raises(duckdb.Error):
        L.load_all(*env)
    monkeypatch.setattr(L.json, "dumps", real)
    assert q(db, "SELECT count(*) FROM raw.order_lines") == [(30,)]


def test_column_order_does_not_matter(env):
    landing, db = env
    write(landing, many(30), header=L.CONTRACT[::-1])
    L.load_all(*env)
    assert q(db, "SELECT DISTINCT order_id, product_name FROM raw.order_lines") == [("O1", "Plain, paper")]


def test_landing_splits_the_source_without_losing_rows(tmp_path):
    files = land(out=tmp_path)
    assert len(files) == 48
    assert sum(len(list(csv.reader(open(f, encoding="utf-8")))) - 1 for f in files) == 9994
