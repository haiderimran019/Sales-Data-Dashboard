select
    customer_id,
    any_value(customer_name)  as customer_name,
    any_value(segment)        as segment,
    min(order_date)           as first_order_date,
    max(order_date)           as last_order_date
from {{ ref('stg_order_lines') }}
group by customer_id
