-- Deduplication should remove the odd line. If it ever removes more than 0.5%, the rule is wrong.
with n as (
    select (select count(*) from {{ source('raw', 'order_lines') }}) as before,
           (select count(*) from {{ ref('stg_order_lines') }})       as after
)
select * from n where before - after > 0.005 * before
