"""The public copy of the warehouse, and the example queries the SQL playground offers on it."""
import json
import os
import sys
from pathlib import Path

import duckdb
import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from export import share  # noqa: E402

DB = Path(os.environ.get("WAREHOUSE_DB", ROOT / "warehouse.duckdb"))
EXAMPLES = json.loads((ROOT.parent / "webapp" / "src" / "data" / "sql-examples.json").read_text())
pytestmark = pytest.mark.skipif(not DB.exists(), reason="run `make all` first")


@pytest.fixture(scope="module")
def shared(tmp_path_factory):
    out = tmp_path_factory.mktemp("share")
    share(DB, out)
    return out


def test_only_finished_tables_are_shared_and_nothing_is_lost(shared):
    with duckdb.connect(str(DB), read_only=True) as con, duckdb.connect(str(shared / "superstore.duckdb"), read_only=True) as pub:
        assert {r[0] for r in pub.execute("SELECT DISTINCT schema_name FROM duckdb_tables()").fetchall()} == {"core", "marts"}
        for schema, table in pub.execute("SELECT schema_name, table_name FROM duckdb_tables()").fetchall():
            rows = con.execute(f"SELECT count(*) FROM {schema}.{table}").fetchone()
            assert pub.execute(f"SELECT count(*) FROM {schema}.{table}").fetchone() == rows
            assert pub.execute(f"SELECT count(*) FROM '{shared / table}.parquet'").fetchone() == rows


@pytest.mark.parametrize("example", EXAMPLES, ids=lambda e: e["title"])
def test_every_example_query_returns_rows(shared, example):
    with duckdb.connect(str(shared / "superstore.duckdb"), read_only=True) as con:
        assert con.execute(example["sql"]).fetchall()
