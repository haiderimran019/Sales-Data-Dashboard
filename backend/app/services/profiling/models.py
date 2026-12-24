from dataclasses import dataclass
from typing import Any


@dataclass
class ColumnProfile:
    original_name: str
    normalized_name: str
    inferred_type: str
    semantic_type: str
    confidence: float
    evidence: list[str]
    null_count: int
    null_percentage: float
    unique_count: int
    uniqueness_percentage: float
    sample_values: list[Any]
    statistics: dict[str, Any]
    top_values: list[dict[str, Any]]
    outlier_count: int = 0
    outlier_percentage: float = 0.0
    outlier_method: str | None = None
