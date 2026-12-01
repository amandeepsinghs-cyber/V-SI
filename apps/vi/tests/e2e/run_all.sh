#!/usr/bin/env bash
# Vi merged front end · full e2e matrix (build.md §W25). Usage: VSI_BASE=http://127.0.0.1:8080 [VSI_BEARER=...] bash run_all.sh
set -u
cd "$(dirname "$0")"
FIX=${VI_FIXTURES:-/tmp/vi_fixtures}
PHOTO="../../../../knowledge/v2/media/open_photos/pipeline_leak_washdown.jpg"
fail=0
for t in fit.cjs camera_flow.cjs ui_flow.cjs ops_flow.cjs harmony_flow.cjs offline_flow.cjs typing_flow.cjs; do
  echo "== $t"; node "$t" 2>&1 | grep -E "FAIL|RESULT|CRASH" || fail=1
done
echo "== merge_api_test.py"; VI_FIXTURES=$FIX uv run --with requests python merge_api_test.py "$PHOTO" 2>&1 | grep -E "FAIL|RESULT"
echo "== w_api_test.py"; uv run --with requests python w_api_test.py 2>&1 | grep -E "FAIL|RESULT"
exit $fail
