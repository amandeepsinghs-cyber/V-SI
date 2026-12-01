#!/usr/bin/env bash
# Cut-over STEP 2 of 2 (merge.md S8) — run ONLY on the owner's "switch".
# Moves 100 % of live traffic to the revision tagged "next" (staged and smoke-checked by infra/cloudrun/deploy.sh),
# optionally clears the live request log (agreed for the cut-over), then smoke-checks the live URL.
# Usage:  VSI_ADMIN_CODE=... bash infra/cloudrun/switch.sh [--clear-log]
# Rollback (one command): gcloud run services update-traffic vsi --region asia-south1 --to-revisions=vsi-00019-g4n=100
set -euo pipefail
PROJECT=v-si-516005
REGION=asia-south1
SERVICE=vsi
export CLOUDSDK_METRICS_ENVIRONMENT=datacloud.jetski
cd "$(dirname "$0")/../.."
NEXT=$(gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" --format=json | \
  python3 -c "import json,sys;print([t for t in json.load(sys.stdin)['status']['traffic'] if t.get('tag')=='next'][0]['revisionName'])")
echo "Switching 100 % of live traffic to $NEXT (rollback: --to-revisions=vsi-00019-g4n=100)"
gcloud run services update-traffic "$SERVICE" --project "$PROJECT" --region "$REGION" --to-revisions="$NEXT=100"
LIVE=$(gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" --format='value(status.url)')
if [ "${1:-}" = "--clear-log" ]; then
  T=$(VSI_URL=$LIVE bash infra/cloudrun/iap_test_token.sh 2>/dev/null)
  curl -s -X POST -H "Authorization: Bearer $T" -H "x-vsi-admin: ${VSI_ADMIN_CODE:?set VSI_ADMIN_CODE}" "$LIVE/api/v2/admin/reset"; echo
fi
VSI_TAG=live VSI_URL=$LIVE bash infra/cloudrun/smoke_preview.sh
