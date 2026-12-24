-- Which products carry the revenue, and which of them lose money anyway?
with p as (
    select product_key, sum(sales) as sales, sum(profit) as profit, sum(quantity)::bigint as units
    from {{ ref('fct_order_lines') }} group by 1
),
ranked as (
    select *, sum(sales) over (order by sales desc, product_key rows unbounded preceding) / sum(sales) over () as cumulative_share
    from p
)
select r.*, d.product_id, d.product_name, d.category, d.sub_category,
    case when cumulative_share <= 0.8 then 'A' when cumulative_share <= 0.95 then 'B' else 'C' end as abc_class,
    profit < 0 as loses_money
from ranked r join {{ ref('dim_product') }} d using (product_key)
