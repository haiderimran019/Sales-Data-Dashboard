# Run from warehouse/. Needs: pip install -r requirements.txt
export WAREHOUSE_DB ?= $(CURDIR)/warehouse.duckdb
DBT = cd dbt && dbt
.PHONY: all land load build docs export test ui dagster clean
all: land load build export
land:    ; python -m ingest.land
load:    ; python -m ingest.load
build:   ; $(DBT) build --profiles-dir .
docs:    ; $(DBT) docs generate --static --profiles-dir .
export:  ; python export.py
test:    ; python -m pytest -q tests
ui:      ; dagster dev -m orchestration.definitions
dagster: ; dagster job execute -m orchestration.definitions -j daily_refresh
clean:   ; rm -rf warehouse.duckdb* landing dbt/target dbt/logs
