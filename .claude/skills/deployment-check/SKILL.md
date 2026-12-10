---
name: deployment-check
description: Deploy or verify the Night Watch service on its single always-on instance and run the live checks (/health, harness, latency, error shapes). Use after Phase 1 and before submission; never deploy after the 22:00 lock.
---
# Deployment check

Guard: if the time is after **2026-12-10 22:00 BST**, stop — no redeploys during the evaluation window.

1. `npm ci && npm run build && npm test` must be green locally.
2. Push to `main` (the platform deploys from GitHub) or run the platform's deploy command — only with the user's go-ahead.
3. Live checks against `<BASE_URL>`:
   - `curl -s -w ' %{http_code} %{time_total}s\n' <BASE_URL>/health` → `{"status":"ok"} 200`
   - `curl -s -X POST <BASE_URL>/decide -d '[1]'` → `400 {"error":"MALFORMED_JSON"}`
   - `curl -s <BASE_URL>/nope` → JSON 404
   - `BASE_URL=<BASE_URL> npm run harness` → record passed/total, p50/max.
4. Platform settings (see `deployment-reviewer` agent): 1 instance, always on, no sleep, health path `/health`.
5. Record URL, commit hash and results in `docs/test-report.md` and README.
