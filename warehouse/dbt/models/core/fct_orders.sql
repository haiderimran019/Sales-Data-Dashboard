-- Grain: one order.
select
    order_id,
    any_value(customer_id)          as customer_id,
    any_value(order_date)           as order_date,
    any_value(geography_key)        as geography_key,
    any_value(ship_mode)            as ship_mode,
    any_value(days_to_ship)         as days_to_ship,
    count(*)                        as line_count,
    sum(quantity)::bigint           as units,
    sum(sales)                      as sales,
    sum(profit)                     as profit,
    row_number() over (partition by any_value(customer_id) order by any_value(order_date), order_id) as customer_order_number
from {{ ref('fct_order_lines') }}
group by order_id
