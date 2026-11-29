#!/usr/bin/env bash
# Автоматизоване резервне копіювання БД sportsclub утилітою mongodump.
#   1) повний дамп у стиснений архів backups/sportsclub_<дата>.archive.gz
#   2) окремий JSON-експорт колекції members (mongoexport) — читабельна копія
#   3) ротація: зберігаються лише KEEP останніх архівів
#   4) перевірка: архів відновлюється в БД sportsclub_restore і кількість документів звіряється
#   5) журнал роботи — backups/backup.log
# Щоденний запуск о 02:00 (Linux, crontab -e):
#   0 2 * * * cd /шлях/до/lab06-mongodb && bash scripts/backup.sh >/dev/null 2>&1
set -euo pipefail
DOCKER=${DOCKER:-docker}
KEEP=${KEEP:-5}
cd "$(dirname "$0")/.."
STAMP=$(date +%Y%m%d_%H%M%S)
ARCHIVE=/backups/sportsclub_${STAMP}.archive.gz
X="$DOCKER exec sportsclub_mongo1"

log() { echo "[$(date '+%F %T')] $*" | tee -a backups/backup.log; }

log "Початок резервного копіювання"
$X mongodump --quiet --db sportsclub --gzip --archive="$ARCHIVE"
log "mongodump → $ARCHIVE"
$X mongoexport --quiet --db sportsclub --collection members --jsonArray --pretty --out "/backups/members_${STAMP}.json"
log "mongoexport members → /backups/members_${STAMP}.json"

# Ротація всередині контейнера (однаково працює з Linux, macOS і Windows)
$X sh -c "ls -1t /backups/sportsclub_*.archive.gz | tail -n +$((KEEP + 1)) | xargs -r rm -f; \
          ls -1t /backups/members_*.json | tail -n +$((KEEP + 1)) | xargs -r rm -f"
log "Ротація: залишено останні $KEEP копій"

# Перевірне відновлення в окрему БД
$X mongorestore --quiet --gzip --archive="$ARCHIVE" --nsFrom 'sportsclub.*' --nsTo 'sportsclub_restore.*' --drop
$X mongosh --quiet --file /lab06/backup/verify_restore.js | tee -a backups/backup.log

echo; echo "Файли резервних копій:"
$X sh -c 'ls -lh /backups | grep -v "^total"'
