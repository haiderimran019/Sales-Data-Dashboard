-- Recency, frequency and money scores (5 is best), measured at the last order date in the data.
with base as (
    select customer_id, date_diff('day', max(order_date), (select max(order_date) from {{ ref('fct_orders') }})) as recency_days,
           count(*) as orders, sum(sales) as sales, sum(profit) as profit
    from {{ ref('fct_orders') }} group by customer_id
),
scored as (
    select *,
        ntile(5) over (order by recency_days desc, customer_id) as r,
        ntile(5) over (order by orders, customer_id)            as f,
        ntile(5) over (order by sales, customer_id)             as m
    from base
)
select s.*, c.customer_name, c.segment,
    case when r >= 4 and f >= 4 then 'Best'
         when r <= 2 and f >= 4 then 'Slipping away'
         when r >= 4 and f <= 2 then 'New or occasional'
         when r <= 2 and f <= 2 then 'Lapsed'
         else 'Steady' end as customer_group
from scored s join {{ ref('dim_customer') }} c using (customer_id)
