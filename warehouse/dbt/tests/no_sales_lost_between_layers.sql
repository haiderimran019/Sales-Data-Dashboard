-- Money in equals money out: raw minus the duplicate lines = fact = orders = monthly mart.
with raw_total as (select sum(cast(sales as decimal(12, 4))) as v from {{ source('raw', 'order_lines') }}),
dupes as (
    select coalesce(sum(cast(sales as decimal(12, 4))), 0) as v from {{ source('raw', 'order_lines') }}
    where cast(row_id as integer) not in (select source_row_id from {{ ref('stg_order_lines') }})
),
totals as (
    select (select v from raw_total) - (select v from dupes)              as expected,
           (select sum(sales) from {{ ref('fct_order_lines') }})          as lines,
           (select sum(sales) from {{ ref('fct_orders') }})               as orders,
           (select sum(sales) from {{ ref('mart_monthly_sales') }})       as monthly,
           (select sum(sales) from {{ ref('mart_product_pareto') }})      as products
)
select * from totals where expected <> lines or lines <> orders or orders <> monthly or monthly <> products
