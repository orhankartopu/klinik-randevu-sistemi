#!/bin/bash
# panel.example.com (ac-randevu) — otomatik günlük DB yedeği. Cron ile çalışır.
set -euo pipefail
DIR=/opt/backups
TS=$(date +%Y%m%d-%H%M)
OUT="$DIR/acrandevu-auto-$TS.sql.gz"
# pipefail sayesinde pg_dump başarısız olursa tüm boru başarısız → yarım dosya kalmaz
docker exec db-randevu pg_dump -U acrandevu --no-owner --no-privileges --clean --if-exists acrandevu | gzip -c > "$OUT.tmp"
mv "$OUT.tmp" "$OUT"          # atomik: app yarım dosyayı listelemez
chmod 600 "$OUT"
# 14 günden eski OTOMATİK yedekleri temizle (elle alınanlara dokunma)
find "$DIR" -name 'acrandevu-auto-*.sql.gz' -mtime +14 -delete
echo "$(date) yedek alindi: $OUT ($(du -h "$OUT" | cut -f1))"
