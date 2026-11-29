#!/usr/bin/env bash
# Print a short-lived IAP credential for automated tests: a JWT self-signed by the vsi-e2e service account via the IAM
# signJwt API (no key file). The SA holds roles/iap.httpsResourceAccessor on the Cloud Run IAP resource.
# Usage: export VSI_BEARER=$(infra/cloudrun/iap_test_token.sh)
set -euo pipefail
SA=${VSI_TEST_SA:-vsi-e2e@v-si-516005.iam.gserviceaccount.com}
URL=${VSI_URL:-https://vsi-350396653536.asia-south1.run.app}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
NOW=$(date +%s)
printf '{"iss":"%s","sub":"%s","aud":"%s/*","iat":%s,"exp":%s}' "$SA" "$SA" "$URL" "$NOW" "$((NOW + 3000))" > "$TMP/claims.json"
CLOUDSDK_METRICS_ENVIRONMENT=datacloud.jetski gcloud iam service-accounts sign-jwt "$TMP/claims.json" "$TMP/jwt" \
  --iam-account="$SA" --project v-si-516005 >/dev/null 2>&1
cat "$TMP/jwt"
