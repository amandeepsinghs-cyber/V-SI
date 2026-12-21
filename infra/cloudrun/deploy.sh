#!/usr/bin/env bash
# Cut-over STEP 1 of 2 (merge.md S8): stage the Vi build on the LIVE service as a 0 % revision tagged "next".
# Nothing changes for users: live traffic stays where it is until infra/cloudrun/switch.sh is run (owner's "switch").
#   next  https://next---vsi-ahumzlc6wa-el.a.run.app   (this build, live settings)
# Live settings = the tested preview settings, with the LIVE data stores:
#   Vi front end · 1 warm instance (session affinity, 60-min timeout for Live) · gen2 · state volume folder "live"
#   Firestore vsi-ops · BigQuery vsi_silver.request_events · Live sessions up to 20 min · Indian-English accent (code default en-IN)
# Rollback at any time: gcloud run services update-traffic vsi --region asia-south1 --to-revisions=vsi-00019-g4n=100
set -euo pipefail
PROJECT=v-si-516005
REGION=asia-south1
SERVICE=vsi
TAG=next
export CLOUDSDK_METRICS_ENVIRONMENT=datacloud.jetski
cd "$(dirname "$0")/../.."
SHA=$(git rev-parse --short HEAD)
IMAGE="$REGION-docker.pkg.dev/$PROJECT/vsi/vsi:vi-$SHA"

(cd apps/vi && npm run build)
test -f apps/vi/dist/index.html
test -f apps/web/dist/index.html  # the image still carries the previous front end (VSI_UI=classic) for rollback by env

gcloud builds submit --project "$PROJECT" --region "$REGION" --config infra/cloudrun/cloudbuild.live.yaml --substitutions "_IMAGE=$IMAGE" .

# the state folder for live must exist before the volume mounts it (only-dir)
gcloud storage ls "gs://$PROJECT-vi-state/live/" >/dev/null 2>&1 || \
  echo "Vi live state folder (chat snapshot, uploads, visuals)" | gcloud storage cp - "gs://$PROJECT-vi-state/live/README.txt"

gcloud run deploy "$SERVICE" --project "$PROJECT" --region "$REGION" \
  --image "$IMAGE" \
  --no-traffic --tag "$TAG" \
  --iap --no-allow-unauthenticated --session-affinity --port 8080 --memory 2Gi --cpu 2 --timeout 3600 \
  --min-instances 1 --max-instances 1 --concurrency 80 \
  --execution-environment gen2 \
  --add-volume name=vistate,type=cloud-storage,bucket=$PROJECT-vi-state,mount-options=only-dir=live \
  --add-volume-mount volume=vistate,mount-path=/state \
  --set-env-vars "VSI_UI=vi,VSI_GCP_PROJECT=$PROJECT,VSI_ANALYZE_MODEL=gemini-4-argon,VSI_FRAME_MODEL=gemini-4-argon,VSI_THINKING_LEVEL=LOW,VSI_STORE=firestore,VSI_FIRESTORE_DB=vsi-ops,VSI_VI_STATE=/state,VSI_RETRIEVAL=on,VSI_VECTOR_REGION=asia-southeast1,VSI_LIVE_REGION=asia-south1,VSI_LIVE_MAX_S=1200,VSI_RATE_PER_10MIN=120,VSI_TTS_VOICE=Aoede,VSI_LIVE_VOICE=Aoede,VSI_YOUTUBE_KEY=${VSI_YOUTUBE_KEY:-$(cat ~/.config/vsi/youtube_key 2>/dev/null)},VSI_ADMIN_CODE=${VSI_ADMIN_CODE:-}" \
  --labels app=v-si,datacloud=jetski,build=vi-$SHA
gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" --format='value(status.traffic)'
VSI_TAG=next VSI_URL=$(gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" --format=json | python3 -c "import json,sys;print([t for t in json.load(sys.stdin)[\"status\"][\"traffic\"] if t.get(\"tag\")==\"next\"][0][\"url\"])") bash infra/cloudrun/smoke_preview.sh
