{# Trim, turn non-breaking spaces into normal ones and collapse runs of spaces. 57 product names in the source need it. #}
{% macro clean_text(column) -%}
    trim(regexp_replace(replace({{ column }}, chr(160), ' '), '\s+', ' ', 'g'))
{%- endmacro %}
