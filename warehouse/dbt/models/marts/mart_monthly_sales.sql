-- Monthly sales with year-on-year change and a trailing 12-month total.
with months as (select distinct year_month from {{ ref('dim_date') }}),
sales as (
    select strftime(order_date, '%Y-%m') as year_month, sum(sales) as sales, sum(profit) as profit,
           count(*) as orders, count(distinct customer_id) as customers
    from {{ ref('fct_orders') }} group by 1
),
filled as (
    select m.year_month, coalesce(s.sales, 0) as sales, coalesce(s.profit, 0) as profit,
           coalesce(s.orders, 0) as orders, coalesce(s.customers, 0) as customers
    from months m left join sales s using (year_month)
    where m.year_month <= (select max(year_month) from sales)
)
select
    year_month, sales, profit, orders, customers,
    profit / nullif(sales, 0)                                                         as margin,
    sales / nullif(lag(sales, 12) over (order by year_month), 0) - 1                  as sales_yoy,
    case when row_number() over (order by year_month) >= 12
         then sum(sales) over (order by year_month rows between 11 preceding and current row) end as sales_last_12m
from filled
