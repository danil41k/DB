# Лабораторна робота №6 — Робота з СУБД MongoDB та реалізація операцій

**Студент:** Остаповець Данило Олександрович
**Предметна область:** Система управління спортивним клубом (продовження БД `sportsclub` з лаб 4–5)
**Рівень:** 3
**Звіт:** [`docs/report.md`](docs/report.md)

## Швидкий старт

Потрібен лише Docker Desktop (Windows / macOS) або Docker (Linux).

```bash
docker compose up -d                         # 3 вузли MongoDB (rs0) + PostgreSQL, перший запуск ~30 с
bash scripts/run_all.sh                      # Windows: .\scripts\run_all.ps1 — усі кроки 01…19
```

Окремий крок (зручно для скрінів):

```bash
docker exec sportsclub_mongo1 mongosh sportsclub --quiet --file /lab06/04_crud_read.js
```

Далі: `scripts/replication.*`, `scripts/backup.*`, `scripts/compare.*` (`.sh` для bash, `.ps1` для PowerShell).
Консоль: `docker exec -it sportsclub_mongo1 mongosh sportsclub`. Compass: `mongodb://localhost:27017/?directConnection=true`.
Скинути все: `docker compose down -v`.

## Файли

| Файл | Рівень | Що робить |
|---|---|---|
| `lab06/01_create_collections.js` | 1 | База `sportsclub`, колекції `members`, `trainers`, `sessions` (+ `branches`) |
| `lab06/02_insert_data.js` | 1 | По 10 документів з вкладеними документами й масивами |
| `lab06/03…06_crud_*.js` | 1 | Вставка, пошук, оновлення, видалення |
| `lab06/07_seed_visits.js` | 1 | 300 000 відвідувань для заміру продуктивності |
| `lab06/08_indexes.js` | 1 | Простий, за спаданням, унікальний (+ multikey) індекси |
| `lab06/09_index_benchmark.js` | 1 | Швидкість запитів без індексів і з індексами |
| `lab06/10_complex_queries.js` | 2 | `$and`, `$or`, `$in`, `$regex`, `$elemMatch`, `$all`, `$expr` |
| `lab06/11_aggregation.js` | 2 | Підрахунок за категоріями, середні, групування, `$bucket`, `$facet` |
| `lab06/12_compound_indexes.js` | 2 | Складені індекси, правило ESR, покривний запит |
| `lab06/13_text_search.js` | 2 | Text-індекс з вагами, фрази, виключення слів |
| `lab06/14_lookup.js` | 2 | `$lookup`: простий, по масиву, з pipeline, anti-join |
| `lab06/15_views.js` | 2 | Три представлення |
| `lab06/16_schema_validation.js` | 3 | JSON Schema для `members` |
| `lab06/17_geo_ttl.js` | 3 | `2dsphere`: `$near`, `$geoNear`, `$geoWithin`; TTL-індекс |
| `lab06/18_versioning.js`, `lib/versioning.js` | 3 | Версіонування з журналом змін, транзакції, відкат |
| `lab06/19_ukrainian_search.js`, `lib/uk_search.js` | 3 | Пошук з українським стемером, collation `uk` |
| `scripts/replication.*`, `lab06/replication/` | 3 | Набір реплік: стан, реплікація, аварія PRIMARY, повернення |
| `scripts/backup.*`, `lab06/backup/` | 3 | `mongodump` + ротація + перевірне відновлення |
| `scripts/compare.*`, `compare/` | 3 | Порівняння PostgreSQL і MongoDB на однакових даних |
| `tools/build_report.py` | — | Перезбирає `docs/report.md` з `docs/report_template.md` і файлів скриптів |

Паролі в `docker-compose.yml` навчальні.
