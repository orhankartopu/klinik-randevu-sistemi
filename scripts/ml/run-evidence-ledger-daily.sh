#!/bin/bash
# =============================================================================
# T3 FORWARD EVIDENCE LEDGER — GUNLUK operasyonel wrapper (Phase 1.26).
#
# NE YAPAR: forward_evidence_monitor.py'yi izole bir python container'da,
#   SALT-OKUMA olarak calistirir; fixed-lead(7d) protokolune gore o anki
#   olgunlasmis (matured) T3 no-show outcome'larini olcup DEGISMEZ (append-only)
#   bir JSONL kanit satiri yazar.
#
# NE YAPMAZ: DB'ye YAZMAZ (readonly session). Prediction URETMEZ. T3 modelini
#   AKTIVE ETMEZ. Hicbir SMS/hatirlatma/gorev/UI aksiyonu YOK. Migration YOK.
#   Retraining YOK. (Shadow prediction'lari ayri run-shadow-daily.sh uretir.)
#
# SIRA: shadow cron'dan (0 6 * * *) SONRA calistirilmali (taze matured outcome).
#   Onerilen cron: 30 6 * * *  (AKTIVASYON AYRI GATE — bu dosya cron'a EKLENMEDI.)
#
# CIKIS KODU: basarisizlikta non-zero (set -e). Gecersiz/eksik TENANT_ID veya
#   DATABASE_URL -> DB'ye baglanmadan fail-closed (monitor exit 3 / bu script exit 2).
# =============================================================================
set -euo pipefail
cd /opt/ac-randevu
mkdir -p logs
LOG=logs/evidence-ledger-cron.log

# --- Tenant: bu production host TEK-TENANT (tenant 1). Explicit; monitor icinde
#     fallback YOK — burada acikca deklare edilir. Cok-tenant olursa bu deger
#     parametrize edilmeli VE ledger identity tenant-aware yapilmalidir (bkz. audit riski).
export TENANT_ID="${TENANT_ID:-1}"

# --- DATABASE_URL: calisma aninda app container env'inden alinir (scriptte plaintext secret YOK).
DBURL=$(docker inspect randevu-app --format "{{range .Config.Env}}{{println .}}{{end}}" \
  | grep "^DATABASE_URL=" | head -1 | cut -d= -f2- || true)
if [ -z "$DBURL" ]; then
  echo "$(date -Iseconds) evidence-ledger: DATABASE_URL bulunamadi (fail)" >> "$LOG"
  exit 2
fi

# --- GIT_COMMIT: deploy edilen repo HEAD (deterministik).
GITC=$(git rev-parse --short HEAD)

# --- Salt-okuma monitor, izole python container (SSE2-uyumlu pinned stack).
#     Metrikler YALNIZ eligible state'te hesaplanir; numpy/scipy/sklearn o an gereklidir.
#     (Aktivasyonda pip yerine on-derlenmis imaj kullanilabilir — audit onerisi.)
docker run --rm --network avrupacerrahi-prod_internal -v /opt/ac-randevu:/app -w /app \
  -e DATABASE_URL="$DBURL" -e TENANT_ID="$TENANT_ID" -e GIT_COMMIT="$GITC" \
  python:3.11-slim bash -lc \
  "pip install -q numpy==1.26.4 scipy==1.10.1 scikit-learn==1.3.2 psycopg2-binary && python scripts/ml/forward_evidence_monitor.py" \
  >> "$LOG" 2>&1

echo "$(date -Iseconds) evidence-ledger done (tenant=$TENANT_ID commit=$GITC)" >> "$LOG"
