select * from {{ ref('mart_cohort_retention') }} where (quarters_later = 0 and retention <> 1) or retention not between 0 and 1
