#!/bin/bash
# T3 forward shadow — GÜNLÜK (is_active=false, HİÇBİR aksiyon). Prediction(yarın)+outcome-matching.
set -e
cd /opt/ac-randevu
mkdir -p logs
DBURL=$(docker inspect randevu-app --format "{{range .Config.Env}}{{println .}}{{end}}" | grep "^DATABASE_URL=" | head -1 | cut -d= -f2-)
TODAY=$(date +%F)
docker run --rm --network avrupacerrahi-prod_internal -v /opt/ac-randevu:/app -w /app \
  -e DATABASE_URL="$DBURL" -e CUTOFF="$TODAY" -e HORIZON=7 -e ART_PATH=/app/artifacts/t3-serve-v2.json \
  -e SHADOW_OUT=/app/logs/shadow-$TODAY.txt \
  node:22-slim node_modules/.bin/tsx --tsconfig tests/tsconfig.itest.json scripts/ml/forward-shadow.ts >> logs/shadow-cron.log 2>&1
echo "$(date -Iseconds) shadow done" >> logs/shadow-cron.log
