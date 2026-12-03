"""Порівняльний аналіз: та сама блог-система в PostgreSQL (нормалізована схема schema.sql)
і в MongoDB (документна модель: коментарі й теги всередині посту).

Обидві бази заповнюються ОДНАКОВИМИ даними (детермінований генератор), а запити виконуються
з одного клієнта (Python у контейнері web), тому час включає однакові мережеві витрати.
Запуск:  docker compose exec web python /compare/benchmark.py  [кількість_постів]
"""
import os
import random
import sys
import time
from datetime import datetime, timedelta

import psycopg2
from psycopg2.extras import execute_values
from pymongo import MongoClient

N_POSTS = int(sys.argv[1]) if len(sys.argv) > 1 else 20000
RUNS = 30

mongo = MongoClient(os.environ["MONGO_URL"])["sportblog_bench"]
pg = psycopg2.connect(os.environ["PG_DSN"])
pg.autocommit = True
cur = pg.cursor()

# ------------------------------------------------------------------ генерація даних
rnd = random.Random(2026)
CATS = ["Тренування", "Харчування", "Відновлення", "Бокс", "Йога", "Кросфіт", "Плавання", "Змагання", "Новини клубу", "Здоров'я"]
TAGS = ["техніка", "початківцям", "сила", "витривалість", "раціон", "білок", "сон", "розтяжка", "травми", "бокс",
        "йога", "дихання", "кросфіт", "гирі", "басейн", "змагання", "рекорд", "новини", "серце", "суглоби"]
WORDS = ("тренування розтяжка сила витривалість харчування білок сон відновлення техніка розминка пульс серце суглоби "
         "присідання жим тяга біг плавання басейн бокс йога дихання кросфіт гирі штанга програма прогрес результат").split()
SENT = ["Почніть з невеликого навантаження і збільшуйте його поступово.", "Регулярність важливіша за інтенсивність.",
        "Слідкуйте за технікою виконання вправ.", "Сон допомагає м'язам відновлюватися.", "Пийте достатньо води.",
        "Тренер допоможе скласти програму.", "Після тренування зробіть розтяжку.", "Записуйте результати в щоденник."]
COMMENTS = ["Дякую, корисно!", "А скільки разів на тиждень?", "Спробую цього тижня.", "Чудово пояснено.", "Можна детальніше?"]
start = datetime(2025, 1, 1)

users = [(f"user{i:02d}", f"user{i:02d}@club.ua", f"Користувач {i:02d}", "a" * 64, "author" if i < 12 else "reader")
         for i in range(1, 31)]
posts, comments = [], []
for i in range(1, N_POSTS + 1):
    words = rnd.sample(WORDS, 4)
    title = " ".join(words).capitalize() + f" №{i}"
    content = " ".join(rnd.choice(SENT) for _ in range(8)) + " " + " ".join(rnd.sample(WORDS, 6))
    author = rnd.randint(1, 11)
    cat = rnd.randint(1, 10)
    tags = rnd.sample(range(1, len(TAGS) + 1), rnd.randint(2, 4))
    published = start + timedelta(minutes=37 * i)
    status = "draft" if i % 25 == 0 else "published"
    posts.append((i, title, f"post-{i}", content, content[:120], author, cat, status, rnd.randint(0, 2000),
                  rnd.randint(0, 40), rnd.randint(0, 5), published, published, tags))
    if status == "published":
        first = len(comments) + 1
        for k in range(rnd.randint(0, 16)):
            parent = first + rnd.randrange(k) if k and rnd.random() < 0.35 else None
            st = "approved" if rnd.random() < 0.85 else rnd.choice(["pending", "rejected"])
            comments.append((len(comments) + 1, i, parent, rnd.randint(1, 30), rnd.choice(COMMENTS), st,
                             published + timedelta(hours=k + 1)))
print(f"Згенеровано: {len(posts)} постів, {len(comments)} коментарів, {len(users)} користувачів")


def timed(fn):
    t0 = time.perf_counter()
    fn()
    return time.perf_counter() - t0


# ------------------------------------------------------------------ завантаження в PostgreSQL
def load_pg():
    cur.execute("TRUNCATE comments, post_tags, posts, tags, categories, users RESTART IDENTITY CASCADE")
    execute_values(cur, "INSERT INTO users (username, email, full_name, password_hash, role) VALUES %s", users)
    execute_values(cur, "INSERT INTO categories (name, slug) VALUES %s", [(c, f"cat-{i}") for i, c in enumerate(CATS, 1)])
    execute_values(cur, "INSERT INTO tags (name) VALUES %s", [(t,) for t in TAGS])
    execute_values(cur, """INSERT INTO posts (post_id, title, slug, content, excerpt, user_id, category_id, status, views,
                           likes, dislikes, created_at, published_at) OVERRIDING SYSTEM VALUE VALUES %s""",
                   [p[:13] for p in posts], page_size=2000)
    execute_values(cur, "INSERT INTO post_tags VALUES %s", [(p[0], t) for p in posts for t in p[13]], page_size=5000)
    execute_values(cur, """INSERT INTO comments (comment_id, post_id, parent_id, user_id, text, status, created_at)
                           OVERRIDING SYSTEM VALUE VALUES %s""", comments, page_size=5000)
    cur.execute("SELECT setval(pg_get_serial_sequence('comments', 'comment_id'), (SELECT max(comment_id) FROM comments))")
    cur.execute("ANALYZE")


# ------------------------------------------------------------------ завантаження в MongoDB (документи)
def load_mongo():
    mongo.client.drop_database("sportblog_bench")
    by_post = {}
    for c in comments:
        by_post.setdefault(c[1], []).append({"_id": c[0], "parent_id": c[2], "user": users[c[3] - 1][0],
                                             "text": c[4], "status": c[5], "created_at": c[6]})
    docs = []
    for p in posts:
        cs = by_post.get(p[0], [])
        u = users[p[5] - 1]
        docs.append({"_id": p[0], "title": p[1], "slug": p[2], "content": p[3], "excerpt": p[4],
                     "author": {"user_id": p[5], "username": u[0], "full_name": u[2]},
                     "category": {"_id": p[6], "name": CATS[p[6] - 1]}, "tags": [TAGS[t - 1] for t in p[13]],
                     "status": p[7], "statistics": {"views": p[8], "likes": p[9], "dislikes": p[10],
                                                    "comments_count": sum(1 for c in cs if c["status"] == "approved")},
                     "comments": cs, "created_at": p[11], "published_at": p[12]})
    for i in range(0, len(docs), 2000):
        mongo.posts.insert_many(docs[i:i + 2000], ordered=False)
    mongo.users.insert_many([{"_id": i, "username": u[0], "full_name": u[2], "role": u[4]} for i, u in enumerate(users, 1)])
    mongo.posts.create_index("slug", unique=True)
    mongo.posts.create_index([("status", 1), ("published_at", -1)])
    mongo.posts.create_index([("author.user_id", 1), ("published_at", -1)])
    mongo.posts.create_index([("tags", 1), ("published_at", -1)])
    mongo.posts.create_index([("title", "text"), ("content", "text")], default_language="none")


print("Завантаження даних...")
t_pg = timed(load_pg)
t_mongo = timed(load_mongo)

# ------------------------------------------------------------------ запити
slugs = [f"post-{rnd.randint(1, N_POSTS)}" for _ in range(RUNS)]
author_ids = [rnd.randint(1, 11) for _ in range(RUNS)]


def avg_ms(fn):
    fn(0)                                    # прогрів
    t0 = time.perf_counter()
    for i in range(RUNS):
        fn(i)
    return (time.perf_counter() - t0) / RUNS * 1000


def q(sql, args=None):
    cur.execute(sql, args)
    return cur.fetchall()


PG = {
    "Q1": lambda i: q("""
        SELECT p.post_id, p.title, p.content, u.full_name, c.name,
               (SELECT array_agg(t.name) FROM post_tags pt JOIN tags t ON t.tag_id = pt.tag_id WHERE pt.post_id = p.post_id),
               (SELECT json_agg(json_build_object('user', cu.username, 'text', cm.text, 'parent', cm.parent_id)
                                ORDER BY cm.created_at)
                  FROM comments cm JOIN users cu ON cu.user_id = cm.user_id
                 WHERE cm.post_id = p.post_id AND cm.status = 'approved')
          FROM posts p JOIN users u ON u.user_id = p.user_id JOIN categories c ON c.category_id = p.category_id
         WHERE p.slug = %s""", (slugs[i],)),
    "Q2": lambda i: q("""
        SELECT p.post_id, p.title, p.excerpt, u.full_name, c.name, p.views, p.published_at,
               (SELECT count(*) FROM comments cm WHERE cm.post_id = p.post_id AND cm.status = 'approved')
          FROM posts p JOIN users u ON u.user_id = p.user_id JOIN categories c ON c.category_id = p.category_id
         WHERE p.status = 'published' ORDER BY p.published_at DESC LIMIT 20 OFFSET 100"""),
    "Q3": lambda i: q("""
        SELECT p.post_id, p.title FROM posts p
          JOIN post_tags pt ON pt.post_id = p.post_id JOIN tags t ON t.tag_id = pt.tag_id
         WHERE t.name IN ('сон', 'розтяжка') AND p.status = 'published'
         GROUP BY p.post_id HAVING count(*) = 2 ORDER BY p.published_at DESC LIMIT 20"""),
    "Q4": lambda i: q("""
        SELECT u.full_name, count(*) AS posts, sum(p.views) FROM posts p JOIN users u ON u.user_id = p.user_id
         WHERE p.status = 'published' GROUP BY u.user_id ORDER BY posts DESC LIMIT 10"""),
    "Q5": lambda i: q("SELECT status, count(*), count(*)::numeric / (SELECT count(*) FROM posts WHERE status = 'published') "
                      "FROM comments GROUP BY status"),
    "Q6": lambda i: q("""
        SELECT post_id, title FROM posts
         WHERE to_tsvector('simple', title || ' ' || content) @@ plainto_tsquery('simple', 'розтяжка')
         ORDER BY published_at DESC LIMIT 20"""),
    "Q7": lambda i: q("SELECT post_id, title FROM posts WHERE user_id = %s AND status = 'published' "
                      "ORDER BY published_at DESC LIMIT 10", (author_ids[i],)),
}
MG = {
    "Q1": lambda i: mongo.posts.find_one({"slug": slugs[i]}),
    "Q2": lambda i: list(mongo.posts.find({"status": "published"},
                                          {"title": 1, "excerpt": 1, "author.full_name": 1, "category.name": 1,
                                           "statistics": 1, "published_at": 1})
                         .sort("published_at", -1).skip(100).limit(20)),
    "Q3": lambda i: list(mongo.posts.find({"status": "published", "tags": {"$all": ["сон", "розтяжка"]}}, {"title": 1})
                         .sort("published_at", -1).limit(20)),
    "Q4": lambda i: list(mongo.posts.aggregate([
        {"$match": {"status": "published"}},
        {"$group": {"_id": "$author.user_id", "name": {"$first": "$author.full_name"}, "posts": {"$sum": 1},
                    "views": {"$sum": "$statistics.views"}}},
        {"$sort": {"posts": -1}}, {"$limit": 10}])),
    "Q5": lambda i: list(mongo.posts.aggregate([
        {"$match": {"status": "published"}}, {"$unwind": "$comments"},
        {"$group": {"_id": "$comments.status", "n": {"$sum": 1}}}])),
    "Q6": lambda i: list(mongo.posts.find({"$text": {"$search": "розтяжка"}}, {"title": 1}).sort("published_at", -1).limit(20)),
    "Q7": lambda i: list(mongo.posts.find({"author.user_id": author_ids[i], "status": "published"}, {"title": 1})
                         .sort("published_at", -1).limit(10)),
}
NAMES = {
    "Q1": "Сторінка посту: автор, категорія, теги, коментарі",
    "Q2": "Стрічка: 6-та сторінка по 20 постів",
    "Q3": "Пости з двома тегами одночасно",
    "Q4": "Топ-10 авторів за кількістю постів",
    "Q5": "Статистика коментарів за статусами",
    "Q6": "Повнотекстовий пошук «розтяжка»",
    "Q7": "Останні пости автора",
    "W1": "Додати коментар (запис)",
    "W2": "Змінити ім'я автора (денормалізація)",
}

results = {}
for key in PG:
    results[key] = (avg_ms(PG[key]), avg_ms(MG[key]))


# ------------------------------------------------------------------ запис
def pg_comment(i):
    with pg.cursor() as c:
        c.execute("BEGIN")
        c.execute("INSERT INTO comments (post_id, user_id, text, status) VALUES (%s, 5, 'Тестовий коментар', 'pending')",
                  (int(slugs[i].split("-")[1]),))
        c.execute("COMMIT")


def mg_comment(i):
    mongo.posts.update_one({"slug": slugs[i]}, {"$push": {"comments": {"_id": 10 ** 9 + i, "user": "user05",
                           "text": "Тестовий коментар", "status": "pending", "created_at": datetime.now()}}})


results["W1"] = (avg_ms(pg_comment), avg_ms(mg_comment))
cur.execute("DELETE FROM comments WHERE text = 'Тестовий коментар'")
mongo.posts.update_many({}, {"$pull": {"comments": {"text": "Тестовий коментар"}}})

results["W2"] = (avg_ms(lambda i: cur.execute("UPDATE users SET full_name = %s WHERE user_id = 3", (f"Ім'я {i}",))),
                 avg_ms(lambda i: mongo.posts.update_many({"author.user_id": 3}, {"$set": {"author.full_name": f"Ім'я {i}"}})))
w2_docs = mongo.posts.count_documents({"author.user_id": 3})

# ------------------------------------------------------------------ обсяг
cur.execute("SELECT sum(pg_total_relation_size(c)) FROM unnest(ARRAY['users','categories','posts','tags','post_tags','comments']::regclass[]) c")
pg_size = float(cur.fetchone()[0]) / 1024 / 1024
mongo.client.admin.command("fsync")
st = mongo.command("dbStats")
mg_size = (st["storageSize"] + st["indexSize"]) / 1024 / 1024


# ------------------------------------------------------------------ вивід
def row(*cols, widths=(5, 50, 14, 14, 22)):
    return " │ ".join(str(c).ljust(w) if i < 2 else str(c).rjust(w) for i, (c, w) in enumerate(zip(cols, widths)))


print()
print(f"Дані: {len(posts)} постів, {len(comments)} коментарів; середнє з {RUNS} запусків, мс")
print(row("№", "Операція", "PostgreSQL", "MongoDB", "Результат"))
print("─" * 115)
for key, (p, m) in results.items():
    faster = f"MongoDB ×{p / m:.1f}" if m < p else f"PostgreSQL ×{m / p:.1f}"
    print(row(key, NAMES[key], f"{p:.2f}", f"{m:.2f}", faster))
print("─" * 115)
print(row("LOAD", "Завантаження всіх даних, с", f"{t_pg:.1f}", f"{t_mongo:.1f}", ""))
print(row("SIZE", "Обсяг з індексами, МБ", f"{pg_size:.1f}", f"{mg_size:.1f}",
          f"MongoDB менше ×{pg_size / mg_size:.1f}" if mg_size < pg_size else f"PostgreSQL менше ×{mg_size / pg_size:.1f}"))
print(f"\nW2: у PostgreSQL змінюється 1 рядок users, у MongoDB — {w2_docs} документів posts (ім'я автора скопійоване в кожен пост).")
