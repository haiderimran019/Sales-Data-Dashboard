"""The quality report must describe the real run, and refuse to describe a run it did not see."""
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import duckdb
import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from quality import TARGET, NotReady, report  # noqa: E402

DB = Path(os.environ.get("WAREHOUSE_DB", ROOT / "warehouse.duckdb"))
pytestmark = pytest.mark.skipif(not DB.exists(), reason="run `make all` first")


@pytest.fixture(scope="module")
def quality():
    return report(DB)


@pytest.fixture
def edited(tmp_path):
    """Report on a copy of dbt's results after changing them."""
    def run(change, db=DB):
        for name in ("run_results.json", "manifest.json"):
            shutil.copy(TARGET / name, tmp_path / name)
        results = json.loads((tmp_path / "run_results.json").read_text())
        change(results)
        (tmp_path / "run_results.json").write_text(json.dumps(results))
        return report(db, tmp_path)
    return run


def a_test(results):
    return next(r for r in results["results"] if r["unique_id"].startswith("test."))


def test_totals_match_the_warehouse(quality):
    s = quality["summary"]
    assert s["files"] == len(quality["files"]) == 48
    assert s["rows_read"] == s["rows_loaded"] + s["rows_quarantined"] == 9994
    with duckdb.connect(str(DB), read_only=True) as con:
        assert con.execute("SELECT count(*) FROM raw.order_lines").fetchone()[0] == s["rows_loaded"]
        assert con.execute("SELECT count(*) FROM raw.quarantine").fetchone()[0] == s["rows_quarantined"]
        for t in quality["tables"]:
            assert con.execute(f"SELECT count(*) FROM {t['layer']}.{t['name']}").fetchone()[0] == t["rows"], t["name"]


def test_every_dbt_test_is_listed_and_explained(quality):
    manifest = json.loads((TARGET / "manifest.json").read_text())
    expected = {n["name"] for n in manifest["nodes"].values() if n["resource_type"] == "test"} | {n["name"] for n in manifest["unit_tests"].values()}
    assert {t["name"] for t in quality["tests"]} == expected
    assert {t["status"] for t in quality["tests"]} == {"pass"}
    for t in quality["tests"]:
        assert t["tables"] and t["protects"].endswith("."), t["name"]
        assert t["protects"] != t["name"].replace("_", " ").capitalize() + ".", f"{t['name']} needs a description"


def test_known_problems_in_the_source_are_reported(quality):
    counts = {f["title"]: f["count"] for f in quality["findings"]}
    assert counts == {"Order lines counted twice": 1, "Product ids used for two products": 32, "Zip codes missing their first zero": 449,
                      "Product names with stray spaces": 57, "Zip codes that cover two cities": 1}


def test_a_failed_test_is_shown_first(edited):
    q = edited(lambda r: a_test(r).update(status="fail", failures=3))
    assert (q["tests"][0]["status"], q["tests"][0]["failures"]) == ("fail", 3)
    assert q["summary"]["tests_passed"] == q["summary"]["tests"] - 1


def test_a_test_that_was_left_out_is_not_called_a_pass(edited):
    q = edited(lambda r: r["results"].remove(a_test(r)))
    assert q["tests"][0]["status"] == "not run"
    assert q["summary"]["tests_passed"] == q["summary"]["tests"] - 1


def test_results_from_another_command_are_refused(edited):
    with pytest.raises(NotReady, match="did not run the tests"):
        edited(lambda r: r["args"].update(which="generate"))


def test_results_older_than_the_data_are_refused(edited):
    with pytest.raises(NotReady, match="out of date"):
        edited(lambda r: r["metadata"].update(generated_at="2001-01-01T00:00:00.000000Z"))


def test_missing_results_are_refused(tmp_path):
    with pytest.raises(NotReady, match="make build"):
        report(DB, tmp_path)


def test_a_refused_file_keeps_its_last_good_rows(quality, edited, tmp_path):
    db = tmp_path / "w.duckdb"
    shutil.copy(DB, db)
    with duckdb.connect(str(db)) as con:
        con.execute("""INSERT INTO ops.load_log SELECT source_file, 'x', 'refused', 10, 0, 10, 'broken export',
                       (SELECT max(finished_at) FROM ops.load_log) + INTERVAL 1 MILLISECOND FROM ops.load_log ORDER BY source_file LIMIT 1""")
    q = edited(lambda r: r["metadata"].update(generated_at="2100-01-01T00:00:00.000000Z"), db)
    assert (q["files"][0]["status"], q["files"][0]["message"]) == ("refused", "broken export")
    assert q["summary"]["files_refused"] == 1
    assert q["summary"]["rows_loaded"] == quality["summary"]["rows_loaded"]


def test_share_writes_the_report(quality, tmp_path):
    subprocess.run([sys.executable, str(ROOT / "export.py"), "--db", str(DB), "--share", str(tmp_path)], check=True, capture_output=True)
    assert json.loads((tmp_path / "quality.json").read_text()) == quality
