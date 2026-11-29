"""Deterministic validators for generated knowledge: PLACEHOLDER signatures (implemented in Stage B1)."""

from pathlib import Path


def validate_schema(artifact_dir: Path, schema_path: Path) -> list[str]:
    """Return a list of errors; empty means every file matches the JSON Schema."""
    raise NotImplementedError


def validate_unique_ids(artifact_dir: Path, id_field: str) -> list[str]:
    raise NotImplementedError


def validate_citations_resolve(evals_dir: Path, sops_dir: Path) -> list[str]:
    """Every expected citation (sopId + line_id) in evals must exist in the SOP corpus."""
    raise NotImplementedError
