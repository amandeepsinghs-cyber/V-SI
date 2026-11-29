#!/usr/bin/env bash
# Deploy unified V-SI (Narrative Pitch Deck + Vulnerability Board + Multimodal Demo App) to Cloud Run
set -euo pipefail

PROJECT_ID="${GOOGLE_CLOUD_PROJECT:-v-si-516005}"
REGION="${GOOGLE_CLOUD_LOCATION:-asia-south1}"
SERVICE_NAME="v-si-super-intelligence"

export CLOUDSDK_METRICS_ENVIRONMENT="${CLOUDSDK_METRICS_ENVIRONMENT:+$CLOUDSDK_METRICS_ENVIRONMENT }datacloud.antigravity"

cd "$(dirname "$0")/.."

gcloud run deploy "${SERVICE_NAME}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --source=. \
  --platform=managed \
  --allow-unauthenticated \
  --set-env-vars="GOOGLE_CLOUD_PROJECT=${PROJECT_ID},GOOGLE_CLOUD_LOCATION=us-central1"
