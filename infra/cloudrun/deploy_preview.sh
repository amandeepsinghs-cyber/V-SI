#!/usr/bin/env bash
# Preview of the merged build (new front end on the Vi back end · build.md §V) WITHOUT touching live traffic.
# It is deployed as a tagged revision of the same Cloud Run service (same Google sign-in / IAP access list), with 0% traffic:
#   live    https://vsi-350396653536.asia-south1.run.app            (unchanged)
#   preview https://preview---vsi-350396653536.asia-south1.run.app  (this build)
# One instance and a 60-minute request timeout. Requests go to Firestore vsi-ops-preview (separate from live, L5);
# uploads, visuals and a snapshot of the chat database live in gs://v-si-516005-vi-state/preview (survive restarts, L1/L8).
set -euo pipefail
PROJECT=v-si-516005
REGION=asia-south1
SERVICE=vsi
TAG=preview
export CLOUDSDK_METRICS_ENVIRONMENT=datacloud.jetski
cd "$(dirname "$0")/../.."

(cd apps/vi && npm run build)
test -f apps/vi/dist/index.html
test -f apps/web/dist/index.html  # the image still carries the previous front end (VSI_UI=classic)

gcloud builds submit --project "$PROJECT" --region "$REGION" --config infra/cloudrun/cloudbuild.preview.yaml .

gcloud run deploy "$SERVICE" --project "$PROJECT" --region "$REGION" \
  --image "$REGION-docker.pkg.dev/$PROJECT/vsi/vsi:merge-preview" \
  --no-traffic --tag "$TAG" \
  --iap --no-allow-unauthenticated --session-affinity --port 8080 --memory 2Gi --cpu 2 --timeout 3600 \
  --min-instances 0 --max-instances 1 --concurrency 80 \
  --execution-environment gen2 \
  --add-volume name=vistate,type=cloud-storage,bucket=v-si-516005-vi-state,mount-options=only-dir=preview \
  --add-volume-mount volume=vistate,mount-path=/state \
  --set-env-vars "VSI_UI=vi,VSI_GCP_PROJECT=$PROJECT,VSI_ANALYZE_MODEL=gemini-4-argon,VSI_FRAME_MODEL=gemini-4-argon,VSI_THINKING_LEVEL=LOW,VSI_STORE=firestore,VSI_FIRESTORE_DB=vsi-ops-preview,VSI_EVENTS_TABLE=v-si-516005.vsi_silver.request_events_preview,VSI_VI_STATE=/state,VSI_RETRIEVAL=on,VSI_VECTOR_REGION=asia-southeast1,VSI_LIVE_REGION=asia-south1,VSI_LIVE_MAX_S=1200,VSI_RATE_PER_10MIN=120,VSI_TTS_VOICE=Aoede,VSI_LIVE_VOICE=Aoede,VSI_YOUTUBE_KEY=${VSI_YOUTUBE_KEY:-$(cat ~/.config/vsi/youtube_key 2>/dev/null)},VSI_ADMIN_CODE=${VSI_ADMIN_CODE:-}" \
  --labels app=v-si,datacloud=jetski
gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" --format='value(status.traffic)'
VSI_URL=$(gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" --format=json | python3 -c "import json,sys;print([t for t in json.load(sys.stdin)[\"status\"][\"traffic\"] if t.get(\"tag\")==\"preview\"][0][\"url\"])") bash infra/cloudrun/smoke_preview.sh
