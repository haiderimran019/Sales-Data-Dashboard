# Superstore warehouse

A small but complete batch pipeline: files land, get checked, load once, and become a tested star schema. The live dashboard reads its output.

```mermaid
flowchart LR
  A[Monthly CSV files] --> B{Checks}
  B -- good rows --> C[(raw.order_lines)]
  B -- bad rows + reasons --> Q[(raw.quarantine)]
  B -- every file --> L[(ops.load_log)]
  C --> S[stg_order_lines]
  S --> D[dim_customer<br>dim_product<br>dim_geography<br>dim_date]
  S --> F[fct_order_lines<br>incremental by month]
  F --> O[fct_orders]
  F & O & D --> M[5 marts]
  S --> W[Dashboard CSV]
  M & O & F & D --> P[Public copy<br>DuckDB + Parquet] --> X[SQL page<br>in the browser]
  L --> Y[quality.json] --> Z[Data quality page]
  T[dbt test results] --> Y
```

**[Browse the models, columns, tests and lineage](https://haiderimran019.github.io/Sales-Data-Dashboard/warehouse/)**

Every finished table is also published as a file, so any DuckDB can read it by URL:

```sql
SELECT customer_group, count(*) AS customers
FROM 'https://haiderimran019.github.io/Sales-Data-Dashboard/warehouse/mart_customer_rfm.parquet'
GROUP BY customer_group;
```

The dataset has under 10,000 rows, so none of this is needed for scale. The point is to do the parts that go wrong in real pipelines properly, on data anyone can check. The single source file is split into 48 monthly files to give the loader a feed to work on.

## What it guarantees

| Promise | How | Checked by |
|---|---|---|
| Running it twice changes nothing | Files are tracked by content hash | `test_running_twice_changes_nothing`, and a CI step that expects 48 skips |
| A corrected file replaces the old rows | Delete and insert per file, in one transaction | `test_corrected_file_replaces_the_old_rows` |
| A crash never leaves half a file | Rollback | `test_crash_part_way_leaves_the_old_data` |
| Bad rows are kept, with reasons | `raw.quarantine` | 7 cases in `test_bad_row_is_quarantined…` |
| A broken export can't wipe good data | The file is refused if a column is missing, it has no rows, or over 5% of rows fail | 3 tests |
| Incremental equals full rebuild | A changed file rebuilds its whole month | `test_incremental_equals_full_refresh` |
| No money appears or disappears | Totals must match across every layer | `no_sales_lost_between_layers.sql` |
| Column names and types can't drift | Enforced dbt contracts on the fact table and all 5 marts | dbt |
| The quality report describes the real run | It is written from `ops.load_log` and dbt's results, and refused if they are missing or older than the data | `test_quality.py` |
| The public copy matches the warehouse | Row counts are compared table by table, and every example query must return rows | `test_share.py` |

## What it found in the "clean" file

The CSV this project used before had problems that a null check doesn't catch:

- **One order line is counted twice** (order US-2014-150119, $281.37). Seven other orders list a product twice with different quantities. Those are real and kept.
- **32 product ids each belong to two different products.** `FUR-FU-10004848` is a wall clock and a picture frame. Grouping by id credits one with the other's sales, so the key here is id plus name.
- **449 zip codes lost their leading zero**, all in the north-east.
- **57 product names contain doubled or invisible spaces**, so an exact search for the name fails.
- One zip code, 92024, covers two cities, so zip alone can't identify a place.

## What the marts say

- **Discounts above 20% lose money.** Lines sold at 21–40% off run at a −15% margin, and above 40% at −77%. Those 1,392 lines lost $135,364, against $286,409 of total profit. This is an association: discounts are not handed out at random.
- **422 of 1,894 products bring in 80% of sales, and 117 of those 422 lose money.**
- **81 regular customers worth $352,000 are slipping away.** They used to order often and haven't for about 200 days on average.

Tables: [results/](results/).

## Run it

```bash
cd warehouse
pip install -r requirements.txt
make all        # land, load, build + test, export
make test       # loader and incremental tests
make ui         # Dagster, with the asset graph and a daily schedule
```

`make all` writes `warehouse.duckdb`, `share/` (the public copy and `quality.json`), `results/` and `../data/processed/superstore_clean.csv`. CI rebuilds everything and fails if the committed files differ.

## Layout

```
ingest/          land.py splits the source, load.py checks and loads it
dbt/             staging, core and marts models, with tests, contracts and a unit test
export.py        the dashboard CSV, result tables and public copy
quality.py       the report behind the Data quality page
orchestration/   Dagster assets, job and schedule
tests/           pytest for the loader, the incremental build, the public copy and the quality report
```

**Stack:** DuckDB · dbt · Dagster · Python · pytest · GitHub Actions
