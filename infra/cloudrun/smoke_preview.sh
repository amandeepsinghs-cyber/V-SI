#!/usr/bin/env bash
# Post-deploy smoke check (I-40; VSI_TAG=preview | next | live, read-only): catches "deployed but not what we meant" in ~20 s.
# Usage: VSI_URL=https://preview---vsi-ahumzlc6wa-el.a.run.app bash infra/cloudrun/smoke_preview.sh
# Checks: the served front end is the one just built (asset hash), key pages and files load, every deck source PDF is
# under the Cloud Run response limit, hero clips and the field pack are served, and the preview uses its own database.
set -uo pipefail
cd "$(dirname "$0")/../.."
URL=${VSI_URL:-https://preview---vsi-ahumzlc6wa-el.a.run.app}
TOKEN=$(VSI_URL=$URL bash infra/cloudrun/iap_test_token.sh 2>/dev/null)
H=(-H "Authorization: Bearer $TOKEN")
fail=0
check() { # name, expected http code, url, [extra curl args]
  local name=$1 want=$2 path=$3; shift 3
  local got; got=$(curl -s -o /dev/null -w "%{http_code}" "${H[@]}" "$@" "$URL$path")
  if [ "$got" = "$want" ]; then echo "PASS $name"; else echo "FAIL $name (HTTP $got, wanted $want)"; fail=1; fi
}
# 1) the front end served is the one in apps/vi/dist
LOCAL_JS=$(grep -o 'assets/index-[^"]*\.js' apps/vi/dist/index.html | head -1)
REMOTE_JS=$(curl -s "${H[@]}" "$URL/" | grep -o 'assets/index-[^"]*\.js' | head -1)
if [ -n "$LOCAL_JS" ] && [ "$LOCAL_JS" = "$REMOTE_JS" ]; then echo "PASS front end = this build ($LOCAL_JS)"; else echo "FAIL front end mismatch (local $LOCAL_JS, served $REMOTE_JS)"; fail=1; fi
check "front-end bundle loads" 200 "/$REMOTE_JS"
check "service worker" 200 "/sw.js"
check "deck" 200 "/deck/"
check "demo screen" 200 "/deck/props/"
check "deck sources index" 200 "/deck/sources/"
check "product page" 200 "/product/"
check "hero manifest" 200 "/kb2/media/hero/hero_manifest.json"
check "hero conveyor clip (range)" 206 "/kb2/media/hero/hero_d1_conveyor_fault_idler.mp4" -r 0-1023
check "field pack (P07)" 200 "/api/fieldpack" -H "X-Vi-Persona: P07"
check "samples (P07)" 200 "/api/samples" -H "X-Vi-Persona: P07"
# 2) every deck source PDF loads and is under the 32 MiB response limit
for f in narrative_deck/sources/*.pdf; do
  n=$(basename "$f"); size=$(stat -c %s "$f")
  if [ "$size" -ge 33554432 ]; then echo "FAIL $n is $((size/1048576)) MiB (over the Cloud Run limit)"; fail=1; continue; fi
  check "source PDF $n" 200 "/deck/sources/$n"
done
# 3) the right data stores for this revision: preview → its own Firestore + events table; next / live → the live ones; durable state
TAG=${VSI_TAG:-preview}
ENV=$(CLOUDSDK_METRICS_ENVIRONMENT=datacloud.jetski gcloud run services describe vsi --project v-si-516005 --region asia-south1 \
  --format=json 2>/dev/null | python3 -c "import json,sys;d=json.load(sys.stdin)['status']['traffic'];tag='$TAG';print([x for x in d if (x.get('percent')==100 if tag=='live' else x.get('tag')==tag)][0]['revisionName'])")
REV_ENV=$(CLOUDSDK_METRICS_ENVIRONMENT=datacloud.jetski gcloud run revisions describe "$ENV" --project v-si-516005 --region asia-south1 \
  --format="value(spec.containers[0].env)" 2>/dev/null)
if [ "$TAG" = "preview" ]; then
  if echo "$REV_ENV" | grep -q "vsi-ops-preview"; then echo "PASS preview uses Firestore vsi-ops-preview ($ENV)"; else echo "FAIL preview database not separated ($ENV)"; fail=1; fi
  if echo "$REV_ENV" | grep -q "request_events_preview"; then echo "PASS preview streams MIS events to request_events_preview"; else echo "FAIL preview MIS events not separated"; fail=1; fi
else
  if echo "$REV_ENV" | grep -q "'value': 'vsi-ops'}" && ! echo "$REV_ENV" | grep -q "preview"; then echo "PASS $TAG uses the live Firestore vsi-ops and live MIS events ($ENV)"; else echo "FAIL $TAG data stores are not the live ones ($ENV)"; fail=1; fi
fi
if echo "$REV_ENV" | grep -q "VSI_VI_STATE"; then echo "PASS durable state folder set"; else echo "FAIL VSI_VI_STATE not set"; fail=1; fi
if echo "$REV_ENV" | grep -q "'value': 'vi'}"; then echo "PASS Vi front end (VSI_UI=vi)"; else echo "FAIL VSI_UI is not vi"; fail=1; fi
check "architecture diagram (today)" 200 "/arch/today.svg"
check "architecture API" 200 "/api/architecture"
[ $fail = 0 ] && echo "SMOKE ALL PASS" || echo "SMOKE FAILED"
exit $fail
