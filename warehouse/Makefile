# Run from warehouse/. Needs: pip install -r requirements.txt
export WAREHOUSE_DB ?= $(CURDIR)/warehouse.duckdb
DBT = cd dbt && dbt
.PHONY: all land load build docs export share test ui dagster clean
all: land load build export share
land:    ; python -m ingest.land
load:    ; python -m ingest.load
build:   ; $(DBT) build --profiles-dir .
docs:    ; $(DBT) docs generate --static --profiles-dir .
export:  ; python export.py
share:   ; python export.py --share share
test:    ; python -m pytest -q tests
ui:      ; dagster dev -m orchestration.definitions
dagster: ; dagster job execute -m orchestration.definitions -j daily_refresh
clean:   ; rm -rf warehouse.duckdb* landing share dbt/target dbt/logs
