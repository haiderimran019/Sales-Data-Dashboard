-- Every day in the years covered, so days without sales still show up as zero.
with bounds as (
    select date_trunc('year', min(order_date)) as first_day,
           date_trunc('year', max(ship_date)) + interval 1 year - interval 1 day as last_day
    from {{ ref('stg_order_lines') }}
)
select
    cast(d as date)              as date_day,
    year(d)                      as year,
    quarter(d)                   as quarter,
    month(d)                     as month,
    strftime(d, '%Y-%m')         as year_month,
    isodow(d)                    as iso_weekday,
    isodow(d) in (6, 7)          as is_weekend
from bounds, unnest(generate_series(first_day, last_day, interval 1 day)) as t(d)
