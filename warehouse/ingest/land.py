"""Split the source CSV into one file per order month, the way a real feed would arrive.

The Superstore file is a single static export. Real pipelines receive files over time, and most of
the hard parts (re-delivery, corrections, late files, bad rows) only exist when they do. Splitting
it gives the loader something honest to work on without inventing any sales data.

Usage: python -m ingest.land [--source ../data/raw/Sample-Superstore.csv] [--out landing] [--until 2017-06]
"""
from __future__ import annotations

import argparse
import csv
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
SOURCE = HERE.parent / "data" / "raw" / "Sample-Superstore.csv"
LANDING = HERE / "landing"


def land(source: Path = SOURCE, out: Path = LANDING, until: str | None = None) -> list[Path]:
    """Write landing/order_month=YYYY-MM/orders.csv for each month up to `until` (inclusive)."""
    with open(source, newline="", encoding="utf-8") as f:
        reader = csv.reader(f)
        header = [h.lstrip("\ufeff") for h in next(reader)]
        month_at = header.index("Order Date")
        months: dict[str, list[list[str]]] = defaultdict(list)
        for row in reader:
            months[row[month_at][:7]].append(row)
    written = []
    for month in sorted(months):
        if until and month > until:
            break
        path = out / f"order_month={month}" / "orders.csv"
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            w.writerow(header)
            w.writerows(months[month])
        written.append(path)
    return written


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--source", type=Path, default=SOURCE)
    ap.add_argument("--out", type=Path, default=LANDING)
    ap.add_argument("--until")
    a = ap.parse_args()
    print(f"Landed {len(land(a.source, a.out, a.until))} monthly files in {a.out}")
