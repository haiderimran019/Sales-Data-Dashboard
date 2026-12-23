-- Margin by discount level. An association: discounts are not handed out at random.
select
    d.category,
    case when discount = 0 then '1. None' when discount <= 0.1 then '2. Up to 10%' when discount <= 0.2 then '3. 11-20%'
         when discount <= 0.4 then '4. 21-40%' else '5. Over 40%' end      as discount_band,
    count(*)                                                                as order_lines,
    sum(sales)                                                              as sales,
    sum(profit)                                                             as profit,
    sum(profit) / nullif(sum(sales), 0)                                     as margin,
    avg(case when profit < 0 then 1.0 else 0 end)                           as share_of_lines_losing_money
from {{ ref('fct_order_lines') }} join {{ ref('dim_product') }} d using (product_key)
group by 1, 2
