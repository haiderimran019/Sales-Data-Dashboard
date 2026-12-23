-- City is part of the key because zip code 92024 appears under both San Diego and Encinitas.
select distinct
    md5(postal_code || '|' || city || '|' || state)  as geography_key,
    postal_code, city, state, region, country
from {{ ref('stg_order_lines') }}
