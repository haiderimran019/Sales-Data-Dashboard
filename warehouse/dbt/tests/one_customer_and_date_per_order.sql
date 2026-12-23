-- fct_orders uses any_value() for these, which is only safe while each order has exactly one.
select order_id from {{ ref('fct_order_lines') }} group by order_id
having count(distinct customer_id) > 1 or count(distinct order_date) > 1 or count(distinct geography_key) > 1 or count(distinct ship_mode) > 1
