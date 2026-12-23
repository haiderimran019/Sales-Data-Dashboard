-- Of the customers who first bought in a given quarter, how many bought again N quarters later?
-- Quarters after the end of the data are absent, not zero.
with orders as (
    select customer_id, date_trunc('quarter', order_date) as q from {{ ref('fct_orders') }}
),
firsts as (select customer_id, min(q) as cohort from orders group by 1),
sizes as (select cohort, count(*) as customers from firsts group by 1),
active as (
    select f.cohort, date_diff('quarter', f.cohort, o.q) as quarters_later, count(distinct customer_id) as active
    from firsts f join orders o using (customer_id) group by 1, 2
),
grid as (
    select s.cohort, s.customers, n as quarters_later
    from sizes s, unnest(range(0, 1 + date_diff('quarter', s.cohort, (select max(q) from orders)))) as t(n)
)
select cast(g.cohort as date) as cohort_quarter, g.customers, g.quarters_later,
       coalesce(a.active, 0) as active_customers, coalesce(a.active, 0) / g.customers as retention
from grid g left join active a using (cohort, quarters_later)
