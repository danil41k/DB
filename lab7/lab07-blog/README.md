# Лабораторна робота №7 — Повний цикл розробки NoSQL застосунку з інтеграцією

**Студент:** Остаповець Данило Олександрович
**Тема:** блог спортивного клубу «Енергія» — MongoDB 8.0 + вебзастосунок Flask
**Рівень:** 3
**Звіт:** [`docs/report.md`](docs/report.md)

## Запуск

Потрібен лише **Docker Desktop** (Windows, macOS Intel / Apple Silicon, Linux). Усе інше працює в контейнерах.

```bash
docker compose up -d
```

Перший запуск триває 1–2 хвилини: збирається образ вебзастосунку, контейнер `seed` створює колекції, індекси та дані.
Після цього відкрийте **http://localhost:8080** (порт 8080, бо на macOS 5000 зайнятий AirPlay).

| Контейнер | Призначення | Порт |
|---|---|---|
| `sportblog_mongo` | MongoDB 8.0, набір реплік `rs0` | 27017 |
| `sportblog_seed` | одноразове наповнення бази, якщо вона порожня | — |
| `sportblog_web` | Flask: сторінки + REST API | 8080 |
| `sportblog_pg` | PostgreSQL 17 для порівняльного аналізу | 5434 |

## Команди

```bash
# кроки лабораторної в mongosh
docker compose exec mongo mongosh sportblog --quiet --file /lab07/04_aggregations.js
bash scripts/run_all.sh                       # усі кроки 01…12 (Windows: .\scripts\run_all.ps1)

docker compose exec web python /tools/api_demo.py      # демонстрація REST API
docker compose exec web python /tools/cache_bench.py   # ефект кешування
docker compose exec web python /compare/benchmark.py   # PostgreSQL vs MongoDB

docker compose exec mongo mongosh sportblog            # консоль MongoDB
docker compose run --rm seed bash /lab07/seed.sh --force   # наповнити базу з нуля
docker compose down -v                                  # видалити все
```

MongoDB Compass: `mongodb://localhost:27017/?directConnection=true`.

## Що де

| Рівень | Завдання | Файли |
|---|---|---|
| 1 | Схема `users`, `posts` (вбудовані коментарі), `categories` (з тегами) + валідація | `lab07/01_schema.js` |
| 1 | Індекси за автором, категорією, датою, тегами, текстом, координатами | `lab07/02_indexes.js` |
| 1 | Дані: 60 постів, 345 коментарів, 20 користувачів, 10 категорій | `lab07/03_seed.js`, `lab07/lib/data.js` |
| 1 | Агрегації: топ-10 авторів, популярні категорії, статистика коментарів | `lab07/04_aggregations.js`, сторінка «Аналітика» |
| 1 | HTML-інтерфейс: стрічка і сторінка посту | `web_app/templates/`, `web_app/static/app.js` |
| 2 | Теги (`$all` / `$in`), повнотекстовий пошук | `lab07/05_tags_search.js`, головна сторінка |
| 2 | Пагінація `$facet` і курсорна | `lab07/06_pagination.js`, `GET /api/posts` |
| 2 | Лайки / дизлайки, перегляди (`$inc` + Bucket) | `lab07/07_ratings_views.js`, сторінка посту |
| 2 | Модерація коментарів | `lab07/08_moderation.js`, сторінка «Модерація» |
| 2 | Форма нового посту | сторінка «+ Новий пост» |
| 3 | Версіонування з історією (транзакції) | `lab07/09_versioning.js`, «Історія змін» |
| 3 | Вкладені коментарі (parent_id + матеріалізований шлях) | `lab07/10_nested_comments.js` |
| 3 | Сповіщення авторам (+ Change Streams) | `lab07/11_notifications.js`, 🔔 у шапці |
| 3 | Геолокація і пошук за координатами | `lab07/12_geo.js`, сторінка «Мапа» |
| 3 | Аналітична панель з графіками (matplotlib) | `web_app/charts.py`, сторінка «Аналітика» |
| 3 | RESTful API | `web_app/api.py`, сторінка «REST API», `tools/api_demo.py` |
| 3 | Кешування популярних запитів | `web_app/cache.py`, `tools/cache_bench.py` |
| 3 | Порівняння з реляційною схемою | `compare/schema.sql`, `compare/benchmark.py` |

Паролі в `docker-compose.yml` навчальні.
