"""Dagster job: land files, load them, then build and test every dbt model, on a daily schedule.

Open the UI with `make ui`. Run it headless with `make dagster`.
"""
from pathlib import Path

import dagster as dg
from dagster_dbt import DagsterDbtTranslator, DbtCliResource, DbtProject, dbt_assets

from ingest.land import land
from ingest.load import DB, LANDING, load_all

project = DbtProject(project_dir=Path(__file__).resolve().parent.parent / "dbt")
project.prepare_if_dev()


class Translator(DagsterDbtTranslator):
    def get_asset_key(self, props):
        # dbt's raw source is the table the loader writes, so draw them as one node.
        if props["resource_type"] == "source":
            return dg.AssetKey(["raw", props["name"]])
        return super().get_asset_key(props)


@dg.asset(group_name="ingest", kinds={"csv"})
def landing_files() -> dg.MaterializeResult:
    """Monthly CSV files, as a real feed would deliver them."""
    return dg.MaterializeResult(metadata={"files": len(land())})


@dg.multi_asset(
    specs=[dg.AssetSpec(dg.AssetKey(["raw", t]), deps=[landing_files], group_name="ingest", kinds={"duckdb"})
           for t in ("order_lines", "quarantine")],
    retry_policy=dg.RetryPolicy(max_retries=2, delay=10))
def raw_tables():
    """Load new and changed files. Fails if any file is refused, so nothing downstream runs on it."""
    results = load_all(LANDING, DB)
    refused = [f"{r.source_file}: {r.message}" for r in results if r.status == "refused"]
    if refused:
        raise dg.Failure("Files refused:\n" + "\n".join(refused), allow_retries=False)
    yield dg.MaterializeResult(asset_key=["raw", "order_lines"], metadata={
        "files_loaded": sum(r.status != "skipped" for r in results), "files_skipped": sum(r.status == "skipped" for r in results),
        "rows_loaded": sum(r.rows_loaded for r in results)})
    yield dg.MaterializeResult(asset_key=["raw", "quarantine"], metadata={"rows": sum(r.rows_quarantined for r in results)})


@dbt_assets(manifest=project.manifest_path, dagster_dbt_translator=Translator())
def warehouse_models(context: dg.AssetExecutionContext, dbt: DbtCliResource):
    yield from dbt.cli(["build"], context=context).stream()


daily = dg.define_asset_job("daily_refresh", selection=dg.AssetSelection.all())

defs = dg.Definitions(
    assets=[landing_files, raw_tables, warehouse_models],
    jobs=[daily],
    schedules=[dg.ScheduleDefinition(job=daily, cron_schedule="0 5 * * *", execution_timezone="Asia/Karachi")],
    resources={"dbt": DbtCliResource(project_dir=project)},
)
