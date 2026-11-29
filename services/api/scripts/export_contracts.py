"""Export API contracts to packages/contracts/ (openapi.json + one JSON Schema per model).

Run: cd services/api && uv run python scripts/export_contracts.py
"""

import json
from pathlib import Path

from app import contracts
from app.main import app
from pydantic import BaseModel

OUT = Path(__file__).resolve().parents[3] / "packages" / "contracts"


def main() -> None:
    (OUT / "schemas").mkdir(parents=True, exist_ok=True)
    (OUT / "openapi.json").write_text(json.dumps(app.openapi(), indent=2), encoding="utf-8")
    n = 0
    for name in dir(contracts):
        obj = getattr(contracts, name)
        if isinstance(obj, type) and issubclass(obj, BaseModel) and obj is not BaseModel:
            path = OUT / "schemas" / f"{name}.schema.json"
            path.write_text(json.dumps(obj.model_json_schema(), indent=2), encoding="utf-8")
            n += 1
    print(f"wrote openapi.json + {n} schemas to {OUT}")


if __name__ == "__main__":
    main()
