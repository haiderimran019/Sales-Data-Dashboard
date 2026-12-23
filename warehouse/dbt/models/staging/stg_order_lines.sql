-- One row per real order line: typed, tidied and with exact duplicates removed.
with typed as (
    select
        cast(row_id as integer)                    as source_row_id,
        order_id,
        cast(order_date as date)                   as order_date,
        cast(ship_date as date)                    as ship_date,
        ship_mode,
        customer_id,
        {{ clean_text('customer_name') }}          as customer_name,
        segment,
        country,
        city,
        state,
        -- The export dropped leading zeros, so Boston's 02108 arrives as 2108.
        lpad(postal_code, 5, '0')                  as postal_code,
        region,
        product_id,
        category,
        sub_category,
        {{ clean_text('product_name') }}           as product_name,
        cast(sales as decimal(12, 4))              as sales,
        cast(cast(quantity as double) as integer)  as quantity,
        cast(discount as decimal(5, 4))            as discount,
        cast(profit as decimal(12, 4))             as profit,
        _source_file,
        _loaded_at
    from {{ source('raw', 'order_lines') }}
),

numbered as (
    -- Two lines that agree on everything except the row number are the same line exported twice.
    -- The same product twice in an order with a different quantity is kept: that is a real order.
    select
        *,
        row_number() over (
            partition by order_id, order_date, ship_date, ship_mode, customer_id, postal_code, city,
                         product_id, product_name, sales, quantity, discount, profit
            order by source_row_id
        ) as copy_number
    from typed
)

select * exclude (copy_number), strftime(order_date, '%Y-%m') as order_month
from numbered
where copy_number = 1
