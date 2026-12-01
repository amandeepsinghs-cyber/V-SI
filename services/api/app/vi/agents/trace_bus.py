"""Real-time WebSocket Trace Bus broadcasting agent/sub-agent/PyTool hops to Tab 5 Architecture."""
from __future__ import annotations

import asyncio
from collections import defaultdict
from typing import Any

from fastapi import WebSocket

from app.vi.db.store import log_audit_trace


class TraceBus:
    def __init__(self) -> None:
        self._clients: set[WebSocket] = set()
        self.call_counts: dict[str, int] = defaultdict(int)
        self.last_latency_ms: dict[str, int] = {}

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self._clients.add(ws)
        await ws.send_json(
            {
                "type": "trace_snapshot",
                "call_counts": dict(self.call_counts),
                "last_latency_ms": dict(self.last_latency_ms),
            }
        )

    def disconnect(self, ws: WebSocket) -> None:
        self._clients.discard(ws)

    def reset(self) -> None:
        self.call_counts.clear()
        self.last_latency_ms.clear()

    async def emit(
        self,
        *,
        session_id: str,
        user_id: str,
        agent_name: str,
        tool_name: str,
        system_name: str,
        latency_ms: int,
        summary: str,
        cached: bool = False,
        payload: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        self.call_counts[agent_name] += 1
        self.call_counts[system_name] += 1
        self.last_latency_ms[system_name] = latency_ms

        record = log_audit_trace(
            session_id=session_id,
            user_id=user_id,
            agent_name=agent_name,
            tool_name=tool_name,
            system_name=system_name,
            latency_ms=latency_ms,
            summary=summary,
            cached=cached,
            payload=payload,
        )
        event = {
            "type": "trace_event",
            "event": record,
            "call_counts": dict(self.call_counts),
            "last_latency_ms": dict(self.last_latency_ms),
        }
        stale: list[WebSocket] = []
        for ws in list(self._clients):
            try:
                await ws.send_json(event)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self._clients.discard(ws)
        return record


trace_bus = TraceBus()
