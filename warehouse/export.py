"""Write the tables other parts of the repo use: the dashboard's CSV and small result tables.
With --share, write the public copy of the warehouse that the SQL page opens instead, and quality.json for the
Data quality page.

Usage: python export.py [--db warehouse.duckdb] [--out ..] [--share share]
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import duckdb

from quality import NotReady, report

HERE = Path(__file__).resolve().parent

# The column names and order the web app already reads.
DASHBOARD = """
SELECT source_row_id AS "Row ID", order_id AS "Order ID", order_date AS "Order Date", ship_date AS "Ship Date",
       ship_mode AS "Ship Mode", customer_id AS "Customer ID", customer_name AS "Customer Name", segment AS "Segment",
       country AS "Country", city AS "City", state AS "State", postal_code AS "Postal Code", region AS "Region",
       product_id AS "Product ID", category AS "Category", sub_category AS "Sub-Category", product_name AS "Product Name",
       sales::DOUBLE AS "Sales", quantity AS "Quantity", discount::DOUBLE AS "Discount", profit::DOUBLE AS "Profit"
FROM staging.stg_order_lines ORDER BY source_row_id"""

RESULTS = {
    "monthly_sales": "SELECT * REPLACE (round(margin, 4) AS margin, round(sales_yoy, 4) AS sales_yoy) FROM marts.mart_monthly_sales ORDER BY year_month",
    "cohort_retention": "SELECT * REPLACE (round(retention, 4) AS retention) FROM marts.mart_cohort_retention ORDER BY 1, 3",
    "discount_bands": "SELECT * REPLACE (round(margin, 4) AS margin, round(share_of_lines_losing_money, 4) AS share_of_lines_losing_money) FROM marts.mart_discount_bands ORDER BY 1, 2",
    "customer_groups": """SELECT customer_group, count(*) AS customers, sum(sales) AS sales, sum(profit) AS profit,
                                 round(avg(recency_days), 1) AS avg_recency_days, round(avg(orders), 2) AS avg_orders
                          FROM marts.mart_customer_rfm GROUP BY 1 ORDER BY sales DESC""",
    "product_classes": """SELECT abc_class, count(*) AS products, sum(sales) AS sales, sum(profit) AS profit,
                                 count(*) FILTER (loses_money) AS products_losing_money FROM marts.mart_product_pareto GROUP BY 1 ORDER BY 1""",
    "reused_product_ids": "SELECT product_id, product_name, category, sub_category FROM core.dim_product WHERE is_reused_id ORDER BY 1, 2",
}


def share(db: Path, out: Path) -> int:
    """The finished tables only (core and marts), as one DuckDB file and as Parquet files."""
    out.mkdir(parents=True, exist_ok=True)
    (out / "superstore.duckdb").unlink(missing_ok=True)
    with duckdb.connect() as con:
        con.execute(f"ATTACH '{db}' AS src (READ_ONLY)")
        # An old storage format, so that browsers and older DuckDB versions can open the file.
        con.execute(f"ATTACH '{out / 'superstore.duckdb'}' AS pub (STORAGE_VERSION 'v1.0.0')")
        tables = con.execute("SELECT schema_name, table_name FROM duckdb_tables() WHERE database_name = 'src' AND schema_name IN ('core', 'marts') ORDER BY 1, 2").fetchall()
        for schema, table in tables:
            con.execute(f"CREATE SCHEMA IF NOT EXISTS pub.{schema}")
            con.execute(f"CREATE TABLE pub.{schema}.{table} AS FROM src.{schema}.{table}")
            con.execute(f"COPY src.{schema}.{table} TO '{out / table}.parquet' (COMPRESSION zstd)")
    return len(tables)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--db", type=Path, default=HERE / "warehouse.duckdb")
    ap.add_argument("--out", type=Path, default=HERE.parent)
    ap.add_argument("--share", type=Path, help="folder for the public copy (superstore.duckdb, Parquet files and quality.json)")
    a = ap.parse_args()
    if a.share:
        try:
            quality = report(a.db)
        except NotReady as problem:
            sys.exit(f"No quality report: {problem}")
        print(f"Shared {share(a.db, a.share)} tables in {a.share}")
        (a.share / "quality.json").write_text(json.dumps(quality, indent=1) + "\n")
        print(f"Wrote quality.json: {quality['summary']['tests_passed']} of {quality['summary']['tests']} tests passed")
        return
    results = a.out / "warehouse" / "results"
    results.mkdir(parents=True, exist_ok=True)
    (a.out / "data" / "processed").mkdir(parents=True, exist_ok=True)
    with duckdb.connect(str(a.db), read_only=True) as con:
        con.sql(DASHBOARD).write_csv(str(a.out / "data" / "processed" / "superstore_clean.csv"))
        for name, sql in RESULTS.items():
            con.sql(sql).write_csv(str(results / f"{name}.csv"))
    print(f"Wrote the dashboard CSV and {len(RESULTS)} result tables")


if __name__ == "__main__":
    main()
