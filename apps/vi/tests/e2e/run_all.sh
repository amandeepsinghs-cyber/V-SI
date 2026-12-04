#!/usr/bin/env bash
# Vi merged front end · full e2e matrix (build.md §W25). Usage: VSI_BASE=http://127.0.0.1:8080 [VSI_BEARER=...] bash run_all.sh
set -u
cd "$(dirname "$0")"
FIX=${VI_FIXTURES:-/tmp/vi_fixtures}
PHOTO="../../../../knowledge/v2/media/open_photos/pipeline_leak_washdown.jpg"
fail=0
for t in fit.cjs camera_flow.cjs ui_flow.cjs ops_flow.cjs harmony_flow.cjs offline_flow.cjs typing_flow.cjs red_alert_flow.cjs echo_gate_test.cjs live_mode_flow.cjs newjoiner_flow.cjs architecture_flow.cjs conversation_flow.cjs; do
  echo "== $t"; node "$t" 2>&1 | grep -E "FAIL|RESULT|CRASH" || fail=1
done
echo "== merge_api_test.py"; VI_FIXTURES=$FIX uv run --with requests python merge_api_test.py "$PHOTO" 2>&1 | grep -E "FAIL|RESULT"
echo "== w_api_test.py"; uv run --with requests python w_api_test.py 2>&1 | grep -E "FAIL|RESULT"
# merge.md gates: no-photo rule (real model) and Live camera-off (real Gemini Live). The drop/reconnect cases (live_resume a/b,
# live_flow.cjs) need a server started with VSI_LIVE_TEST_HOOKS=1, so they run only when LIVE_HOOKS=1 is set for this script.
echo "== no_photo_test.py"; uv run --with requests python ../no_photo_test.py 2>&1 | grep -E "FAIL|RESULT"
if [ "${LIVE_HOOKS:-0}" = "1" ]; then
  echo "== live_resume_test.py a b c d"; uv run --with websockets python ../live_resume_test.py a b c d 2>&1 | grep -E "FAIL|RESULT"
  echo "== live_flow.cjs"; node live_flow.cjs 2>&1 | grep -E "FAIL|RESULT"
  echo "== live_show_flow.cjs"; node live_show_flow.cjs 2>&1 | grep -E "FAIL|RESULT"
else
  echo "== live_resume_test.py c d"; uv run --with websockets python ../live_resume_test.py c d 2>&1 | grep -E "FAIL|RESULT"
fi
exit $fail
