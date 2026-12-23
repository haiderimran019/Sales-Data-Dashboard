-- product_id is not a key: 32 ids are shared by two different products (one is both a wall clock and
-- a picture frame). Joining on it would credit one product with the other's sales, so the key is the
-- id and name together, and the reuse is flagged.
select
    md5(product_id || '|' || product_name)                                as product_key,
    product_id,
    product_name,
    any_value(category)                                                   as category,
    any_value(sub_category)                                               as sub_category,
    count(*) over (partition by product_id) > 1                           as is_reused_id
from {{ ref('stg_order_lines') }}
group by product_id, product_name
