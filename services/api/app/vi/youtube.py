"""Live YouTube search for training clips (YouTube Data API v3).

Vi builds a search from what it knows (asset, fluid, hazard) and finds a short, embeddable, safe-search training video.
Anything slow, failing or unsuitable returns None so the caller can fall back to a known-good clip.
The API key comes from VSI_YOUTUBE_KEY (restricted to the YouTube Data API; never in git).
"""
from __future__ import annotations

import json
import os
import re
import urllib.parse
import urllib.request
from typing import Any

API = "https://www.googleapis.com/youtube/v3"
TIMEOUT_S = float(os.environ.get("VSI_YOUTUBE_TIMEOUT_S", "3"))
MAX_SECONDS = 10 * 60  # training clips only, not hour-long lectures


def _get(path: str, params: dict[str, Any]) -> dict[str, Any]:
    url = f"{API}/{path}?{urllib.parse.urlencode(params)}"
    with urllib.request.urlopen(url, timeout=TIMEOUT_S) as r:  # noqa: S310  fixed https host
        return json.loads(r.read().decode())


def _seconds(iso: str) -> int:
    m = re.fullmatch(r"P(?:\d+D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", iso or "")
    if not m:
        return 0
    h, mi, s = (int(x or 0) for x in m.groups())
    return h * 3600 + mi * 60 + s


_STOP = {"and", "the", "for", "how", "to", "of", "a", "an", "in", "on", "with", "training", "video", "safety", "procedure", "use"}
_TOPIC = re.compile(r"spill|oil|leak|absorb|contain|boom|sorbent|kit|hazmat|chemical|fire|extinguish|loto|lockout|ppe", re.I)


def _relevant(query: str, text: str) -> bool:
    """The clip must be about the situation: a hazard word plus at least two of the query's own words."""
    words = {w for w in re.findall(r"[a-z0-9]+", query.lower()) if len(w) > 2 and w not in _STOP}
    hits = {w for w in words if w in text.lower()}
    return bool(_TOPIC.search(text)) and len(hits) >= min(2, len(words))


def _broaden(query: str) -> str:
    """Keep only the hazard words, e.g. 'hydraulic oil spill centrifugal pump flange ...' -> 'oil spill kit containment training'."""
    keep = [w for w in re.findall(r"[a-z]+", query.lower()) if _TOPIC.fullmatch(w) or w in ("hydraulic", "cleanup", "response")]
    base = " ".join(dict.fromkeys(keep)) or query
    return f"{base} spill kit containment training" if "kit" not in base else f"{base} training"


def search_training_video(query: str) -> dict[str, Any] | None:
    hit = _search(query)
    if hit is None and _broaden(query) != query:
        hit = _search(_broaden(query))
        if hit:
            hit["query"] = _broaden(query)
    return hit


def _search(query: str) -> dict[str, Any] | None:
    key = os.environ.get("VSI_YOUTUBE_KEY", "").strip()
    if not key or not query.strip():
        return None
    try:
        found = _get("search", {"part": "snippet", "type": "video", "q": query, "maxResults": 6, "safeSearch": "strict",
                                "videoEmbeddable": "true", "relevanceLanguage": "en", "key": key})
        ids = [i["id"]["videoId"] for i in found.get("items", []) if i.get("id", {}).get("videoId")]
        if not ids:
            return None
        info = _get("videos", {"part": "contentDetails,status,snippet", "id": ",".join(ids), "key": key})
        by_id = {v["id"]: v for v in info.get("items", [])}
        for vid in ids:  # keep YouTube's relevance order
            v = by_id.get(vid)
            if not v or not v.get("status", {}).get("embeddable", False):
                continue
            secs = _seconds(v.get("contentDetails", {}).get("duration", ""))
            sn = v.get("snippet", {})
            text = f"{sn.get('title', '')} {sn.get('description', '')[:600]} {' '.join(sn.get('tags', [])[:20])}"
            if not 45 <= secs <= MAX_SECONDS or "#shorts" in text.lower() or not _relevant(query, text):
                continue
            return {"videoId": vid, "title": sn.get("title", ""), "channel": sn.get("channelTitle", ""), "seconds": secs, "query": query}
    except Exception:  # noqa: BLE001  network, quota or API error -> caller falls back
        return None
    return None
