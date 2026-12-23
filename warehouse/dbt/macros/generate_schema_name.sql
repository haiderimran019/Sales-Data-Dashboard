{# Use the schema name as written (staging, core, marts) instead of prefixing it with "main_". #}
{% macro generate_schema_name(custom_schema_name, node) -%}
    {{ (custom_schema_name or target.schema) | trim }}
{%- endmacro %}
