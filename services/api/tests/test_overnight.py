"""Overnight loose ends (I-57): L6 detail retry, L5 preview events table, L12 Live session length, architecture diagrams in step."""
from __future__ import annotations

import pathlib

import pytest

REPO = pathlib.Path(__file__).resolve().parents[3]


def test_detail_call_retries_once():
    from app.v2 import api
    calls = {"n": 0}

    def flaky(x):
        calls["n"] += 1
        if calls["n"] == 1:
            raise RuntimeError("transient model error")
        return {"ok": x}

    assert api._retry_once(flaky, 7) == {"ok": 7}
    assert calls["n"] == 2


def test_detail_call_gives_up_after_one_retry():
    from app.v2 import api

    def broken():
        raise RuntimeError("down")

    with pytest.raises(RuntimeError):
        api._retry_once(broken)


def test_preview_and_live_use_separate_stores():
    prev = (REPO / "infra/cloudrun/deploy_preview.sh").read_text()
    live = (REPO / "infra/cloudrun/deploy.sh").read_text()
    assert "VSI_FIRESTORE_DB=vsi-ops-preview" in prev and "request_events_preview" in prev
    assert "VSI_FIRESTORE_DB=vsi-ops," in live and "preview" not in live.split("--set-env-vars", 1)[1].split("\n", 1)[0]
    assert "--no-traffic --tag \"$TAG\"" in live and "TAG=next" in live  # staging never moves traffic
    for s in (prev, live):
        assert "VSI_LIVE_MAX_S=1200" in s and "--timeout 3600" in s


def test_architecture_diagrams_match_the_code():
    from app.v2 import live
    from app.vi.architecture import TARGET_FLOW, TODAY_FLOW
    today = (REPO / "apps/vi/public/arch/today.svg").read_text()
    target = (REPO / "apps/vi/public/arch/target.svg").read_text()
    for t in live._tools():
        for fd in t.function_declarations or []:
            assert fd.name in today, f"Live tool {fd.name} missing from today.svg — rerun scripts/build_architecture_svgs.py"
    import re
    assert len(set(re.findall(r'data-num="(\d+)"', today))) == len(TODAY_FLOW)
    assert len(set(re.findall(r'data-num="(\d+)"', target))) == len(TARGET_FLOW)
    assert "Model Armor" not in today and "Agent Engine" not in today
