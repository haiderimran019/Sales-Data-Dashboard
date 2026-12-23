{# Trim, turn non-breaking spaces into normal ones and collapse runs of spaces. 278 product names need it. #}
{% macro clean_text(column) -%}
    trim(regexp_replace(replace({{ column }}, chr(160), ' '), '\s+', ' ', 'g'))
{%- endmacro %}
