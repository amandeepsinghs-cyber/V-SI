"""Data generation entrypoint: PLACEHOLDER (Stage B, blocked on demo flow lock).

Usage (after flow lock):  python knowledge/generators/generate.py --artifact sops|drona|evals|i18n|scenes|reports
"""

import argparse
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
FLOW = HERE.parents[1] / "docs" / "demo" / "DEMO_FLOW.md"
ARTIFACTS = ("sops", "drona", "evals", "i18n", "scenes", "reports")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--artifact", choices=ARTIFACTS, required=True)
    args = parser.parse_args()
    if not FLOW.exists() or "status: locked" not in FLOW.read_text(encoding="utf-8"):
        print(f"[blocked] '{args.artifact}' generation waits for a locked demo flow at {FLOW}.")
        return 2
    raise NotImplementedError(f"Brief + generator for '{args.artifact}' are written in Stage B1.")


if __name__ == "__main__":
    sys.exit(main())
