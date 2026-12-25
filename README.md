# Autoboard

A sales dashboard with a real data pipeline behind it. It is for anyone who wants to see where a store makes and loses money, and how far to trust the numbers.

**[Open the live dashboard](https://haiderimran019.github.io/Sales-Data-Dashboard/)**. No sign-in, and your files stay in your browser.

![The Data quality page: 39 of 39 checks passed, 48 files loaded, and the problems found in the source file](docs/screenshot.png)

## What you can do

- **Explore** sales, profit, customers and products for any dates.
- **Query the data with SQL** in the browser, starting from example questions.
- **Check the data quality**: every file, row and test from the last run.
- **See a forecast** next to its own measured error.
- **Load your own file**: CSV, Excel, PDF or Word.

## What the data says

- **Big discounts lose money.** The 1,392 order lines with more than 20% off lost $135,364. Total profit was $286,409.
- **The "clean" source file was not clean.** The pipeline found an order line counted twice, 32 product ids shared by two products, and 449 zip codes missing their first zero.
- **The revenue forecast misses by 18.8% a month on average.** Repeating last year misses by 23.6%. The profit forecast misses by 74.6%, so the page marks it as not reliable.

## How it works

```mermaid
flowchart LR
  A[48 monthly files] --> B[Check and load<br>Python]
  B --> C[Clean, model and test<br>dbt + DuckDB]
  C --> D[Dashboard<br>React]
```

DuckDB is a small database that runs without a server. dbt builds the tables in SQL and tests them. Dagster can run it all on a schedule. A failed test stops the build, so bad data does not reach the site.

More detail: [the pipeline](warehouse/README.md) · [the forecast](docs/forecast.md) · [the optional backend](backend/README.md) · [the first analysis](notebooks/)

## Run it

You need Python 3.12 and Node 22 or newer.

```bash
python3.12 -m venv .venv && source .venv/bin/activate
cd warehouse
pip install -r requirements.txt
make all                 # build and test the data

cd ../webapp
npm ci
npm run dev              # http://localhost:5173
```

To run the tests, use `make test` in `warehouse/` and `npm test` in `webapp/`.

## Limits

- It uses one public sample dataset (Superstore, 2014 to 2017) with under 10,000 rows. The pipeline is there to do the job properly, not because the data is big.
- Four years is a short history for a forecast. It knows nothing about prices, stock or marketing.
- The link between discounts and losses is a pattern, not proof of cause.

## Licence

[MIT](LICENSE)
