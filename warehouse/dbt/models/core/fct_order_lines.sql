-- Grain: one product line on one order. Incremental by month: when a landed file is new or corrected,
-- its whole month is deleted and rebuilt, so rows removed at source disappear here too.
{{ config(materialized='incremental', incremental_strategy='delete+insert', unique_key='order_month',
          on_schema_change='fail') }}

with lines as (
    select * from {{ ref('stg_order_lines') }}
    {% if is_incremental() %}
    where order_month in (
        select distinct order_month from {{ ref('stg_order_lines') }}
        where _loaded_at > (select coalesce(max(loaded_at), timestamp '1900-01-01') from {{ this }})
    )
    {% endif %}
)

select
    source_row_id                                          as order_line_id,
    order_id,
    order_month,
    order_date,
    ship_date,
    customer_id,
    md5(product_id || '|' || product_name)                 as product_key,
    md5(postal_code || '|' || city || '|' || state)        as geography_key,
    ship_mode,
    quantity,
    discount,
    sales,
    profit,
    cast(sales / nullif(1 - discount, 0) as decimal(14, 4)) as list_price_sales,
    ship_date - order_date                                 as days_to_ship,
    _loaded_at                                             as loaded_at
from lines
