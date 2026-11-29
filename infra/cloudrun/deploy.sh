#!/usr/bin/env bash
# Deploy V-SI v2 (web + API, single service) to Cloud Run with HTTPS (needed for phone camera/mic).
set -euo pipefail
PROJECT=v-si-516005
REGION=asia-south1
SERVICE=vsi
export CLOUDSDK_METRICS_ENVIRONMENT=datacloud.jetski
cd "$(dirname "$0")/../.."

# Build + typecheck the web app locally; the image ships this dist/.
(cd apps/web && npm run build)
test -f apps/web/dist/index.html

gcloud builds submit --project "$PROJECT" --region "$REGION" --config infra/cloudrun/cloudbuild.yaml .

gcloud run deploy "$SERVICE" --project "$PROJECT" --region "$REGION" \
  --image "$REGION-docker.pkg.dev/$PROJECT/vsi/vsi:latest" \
  --iap --no-allow-unauthenticated --session-affinity --port 8080 --memory 2Gi --cpu 2 --timeout 300 \
  --min-instances 1 --max-instances 3 --concurrency 80 \
  --set-env-vars "VSI_GCP_PROJECT=$PROJECT,VSI_ANALYZE_MODEL=gemini-4-argon,VSI_FRAME_MODEL=gemini-4-argon,VSI_THINKING_LEVEL=LOW,VSI_STORE=firestore,VSI_RETRIEVAL=on,VSI_VECTOR_REGION=asia-southeast1,VSI_LIVE_REGION=asia-south1,VSI_RATE_PER_10MIN=120,VSI_TTS_VOICE=Achernar,VSI_LIVE_VOICE=Achernar,VSI_ADMIN_CODE=${VSI_ADMIN_CODE:-}" \
  --labels app=v-si,datacloud=jetski
gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" --format='value(status.url)'
