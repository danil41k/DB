"""Робота з базою даних блогу: усі запити до MongoDB зібрано тут, сторінки і REST API лише викликають ці функції."""
import os
import re
from datetime import datetime, timezone
from math import ceil

from bson import ObjectId
from pymongo import MongoClient, ReturnDocument
from pymongo.errors import PyMongoError

from cache import cache, cached

client = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017/?directConnection=true"))
db = client[os.environ.get("MONGO_DB", "sportblog")]

POST_LIST_FIELDS = {"title": 1, "slug": 1, "excerpt": 1, "author": 1, "category": 1, "tags": 1,
                    "statistics": 1, "published_at": 1, "location.place": 1}

TRANSLIT = dict(zip("абвгґдеєжзиіїйклмнопрстуфхцчшщьюя",
                    ["a", "b", "v", "h", "g", "d", "e", "ie", "zh", "z", "y", "i", "i", "i", "k", "l", "m", "n", "o",
                     "p", "r", "s", "t", "u", "f", "kh", "ts", "ch", "sh", "shch", "", "iu", "ia"]))


def now():
    return datetime.now(timezone.utc)


def slugify(text):
    text = re.sub(r"['’ʼ]", "", text.lower())
    text = "".join(TRANSLIT.get(ch, ch) for ch in text)
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def oid(value):
    return value if isinstance(value, ObjectId) else ObjectId(str(value))


# ------------------------------------------------------------------ користувачі та категорії

def users():
    return list(db.users.find({}, {"password_hash": 0}).sort([("role", 1), ("full_name", 1)]))


def get_user(username):
    return db.users.find_one({"username": username}, {"password_hash": 0})


@cached("categories", ttl=300)
def categories():
    return list(db.categories.find().sort("name", 1))


# ------------------------------------------------------------------ список постів (пагінація, фільтри, пошук)

@cached("posts", ttl=30)
def list_posts(page=1, size=10, q="", tags=(), tag_mode="all", category="", author="", sort="new"):
    match = {"status": "published"}
    if q:
        match["$text"] = {"$search": q}
    if tags:
        match["tags"] = {"$all" if tag_mode == "all" else "$in": list(tags)}
    if category:
        match["category._id"] = category
    if author:
        match["author.username"] = author
    order = {"new": {"published_at": -1, "_id": -1},
             "popular": {"statistics.views": -1, "_id": -1},
             "liked": {"statistics.likes": -1, "_id": -1}}.get(sort, {"published_at": -1, "_id": -1})
    if q:
        order = {"score": {"$meta": "textScore"}, **order}
    projection = dict(POST_LIST_FIELDS)
    if q:
        projection["score"] = {"$meta": "textScore"}
    result = next(db.posts.aggregate([
        {"$match": match},
        {"$sort": order},
        {"$facet": {
            "meta": [{"$count": "total"}],
            "items": [{"$skip": (page - 1) * size}, {"$limit": size}, {"$project": projection}],
        }},
    ]))
    total = result["meta"][0]["total"] if result["meta"] else 0
    return {"items": result["items"], "total": total, "page": page, "size": size, "pages": max(1, ceil(total / size))}


def all_tags():
    return [t["_id"] for t in db.posts.aggregate([
        {"$match": {"status": "published"}}, {"$unwind": "$tags"},
        {"$group": {"_id": "$tags", "n": {"$sum": 1}}}, {"$sort": {"n": -1, "_id": 1}}])]


# ------------------------------------------------------------------ один пост, коментарі

def get_post(slug):
    return db.posts.find_one({"slug": slug})


def comment_tree(comments, show_all=False):
    """Рекурсивно будує дерево з плоского масиву коментарів (parent_id). Читач бачить лише схвалені."""
    visible = [c for c in comments if show_all or c["status"] == "approved"]
    ids = {c["_id"] for c in visible}

    def children(parent_id):
        return [{"comment": c, "replies": children(c["_id"])}
                for c in sorted(visible, key=lambda c: c["created_at"])
                if c.get("parent_id") == parent_id and (parent_id is None or parent_id in ids)]
    return children(None)


def add_view(post_id):
    post_id = oid(post_id)
    day = now()
    db.posts.update_one({"_id": post_id}, {"$inc": {"statistics.views": 1}})
    db.post_views.update_one({"post_id": post_id, "month": day.strftime("%Y-%m")},
                             {"$inc": {"days." + day.strftime("%d"): 1, "total": 1}}, upsert=True)


def react(post_id, user_id, kind):
    """Лайк або дизлайк: один голос від користувача; протилежний голос знімається."""
    post_id, user_id = oid(post_id), oid(user_id)
    mine, other = ("likes", "dislikes") if kind == "like" else ("dislikes", "likes")
    db.posts.update_one({"_id": post_id, "reactions." + other: user_id},
                        {"$pull": {"reactions." + other: user_id}, "$inc": {"statistics." + other: -1}})
    db.posts.update_one({"_id": post_id, "reactions." + mine: {"$ne": user_id}},
                        {"$addToSet": {"reactions." + mine: user_id}, "$inc": {"statistics." + mine: 1}})
    cache.invalidate("posts", "stats")
    return db.posts.find_one({"_id": post_id}, {"statistics": 1})["statistics"]


def create_post(data, user):
    title = data["title"].strip()
    content = data["content"].strip()
    category = db.categories.find_one({"_id": data["category"]})
    if not category:
        raise ValueError("Невідома категорія")
    tags = [t.strip().lower() for t in re.split(r"[,\s]+", data.get("tags", "")) if t.strip()][:10]
    slug = slugify(title)
    if db.posts.count_documents({"slug": slug}):
        slug += "-" + now().strftime("%H%M%S")
    status = data.get("status", "published")
    post = {
        "title": title, "slug": slug, "content": content,
        "excerpt": (content[:160].rsplit(" ", 1)[0] + "…") if len(content) > 160 else content,
        "author": {"user_id": user["_id"], "username": user["username"], "full_name": user["full_name"]},
        "category": {"_id": category["_id"], "name": category["name"]},
        "tags": list(dict.fromkeys(tags)), "status": status,
        "statistics": {"views": 0, "likes": 0, "dislikes": 0, "comments_count": 0},
        "reactions": {"likes": [], "dislikes": []}, "comments": [], "version": 1,
        "created_at": now(), "published_at": now() if status == "published" else None, "updated_at": now(),
    }
    if data.get("lat") and data.get("lng"):
        post["location"] = {"type": "Point", "coordinates": [float(data["lng"]), float(data["lat"])],
                            "place": data.get("place") or "Місце на мапі"}
    db.posts.insert_one(post)
    cache.invalidate("posts", "stats")
    return post


# ------------------------------------------------------------------ версіонування

EDITABLE = ("title", "excerpt", "content", "tags", "category")


def edit_post(post_id, changes, editor, comment=""):
    """Знімок поточних полів -> post_versions, потім оновлення посту і version+1. Усе в одній транзакції."""
    post_id = oid(post_id)
    with client.start_session() as session:
        def txn(s):
            cur = db.posts.find_one({"_id": post_id}, session=s)
            changed = [f for f in changes if cur.get(f) != changes[f]]
            if not changed:
                return cur["version"]
            db.post_versions.insert_one({
                "post_id": post_id, "version": cur["version"], "snapshot": {f: cur.get(f) for f in EDITABLE},
                "edited_by": editor, "edited_at": now(), "comment": comment, "changed_fields": changed}, session=s)
            r = db.posts.update_one({"_id": post_id, "version": cur["version"]},
                                    {"$set": {**changes, "updated_at": now()}, "$inc": {"version": 1}}, session=s)
            if r.modified_count != 1:
                raise ValueError("Пост змінив хтось інший — повторіть редагування")
            return cur["version"] + 1
        version = session.with_transaction(txn)
    cache.invalidate("posts", "stats")
    return version


def history(post_id):
    return list(db.post_versions.find({"post_id": oid(post_id)}).sort("version", -1))


def restore(post_id, version, editor):
    v = db.post_versions.find_one({"post_id": oid(post_id), "version": int(version)})
    if not v:
        raise ValueError("Такої версії немає")
    return edit_post(post_id, v["snapshot"], editor, f"відновлено версію {version}")


# ------------------------------------------------------------------ коментарі, сповіщення, модерація

def add_comment(post_id, user, text, parent_id=None):
    """Коментар (status=pending) + сповіщення автору посту / автору батьківського коментаря — в одній транзакції."""
    post_id = oid(post_id)
    text = text.strip()
    if len(text) < 2:
        raise ValueError("Коментар надто короткий")
    with client.start_session() as session:
        def txn(s):
            post = db.posts.find_one({"_id": post_id}, {"title": 1, "author": 1, "comments": 1}, session=s)
            parent = next((c for c in post["comments"] if str(c["_id"]) == str(parent_id)), None) if parent_id else None
            cid = ObjectId()
            comment = {
                "_id": cid, "parent_id": parent["_id"] if parent else None,
                "path": f"{parent['path']}/{cid}" if parent else str(cid),
                "depth": parent["depth"] + 1 if parent else 0,
                "author": {"user_id": user["_id"], "username": user["username"]},
                "text": text, "status": "approved" if user["role"] == "admin" else "pending", "created_at": now(),
            }
            if comment["depth"] > 5:
                raise ValueError("Занадто глибока вкладеність")
            db.posts.update_one({"_id": post_id}, {"$push": {"comments": comment}}, session=s)
            notes = []
            if post["author"]["user_id"] != user["_id"]:
                notes.append({"user_id": post["author"]["user_id"], "type": "comment",
                              "message": f"{user['username']} прокоментував «{post['title']}»"})
            if parent and parent["author"]["user_id"] not in (user["_id"], post["author"]["user_id"]):
                notes.append({"user_id": parent["author"]["user_id"], "type": "reply",
                              "message": f"{user['username']} відповів на ваш коментар до «{post['title']}»"})
            for n in notes:
                n.update({"post_id": post_id, "comment_id": cid, "read": False, "created_at": now()})
                db.notifications.insert_one(n, session=s)
            return comment
        return session.with_transaction(txn)


def moderation_queue():
    return list(db.posts.aggregate([
        {"$match": {"comments.status": "pending"}},
        {"$unwind": "$comments"},
        {"$match": {"comments.status": "pending"}},
        {"$sort": {"comments.created_at": 1}},
        {"$project": {"post_id": "$_id", "title": 1, "slug": 1, "comment": "$comments"}},
    ]))


def moderate(post_id, comment_id, status, moderator):
    if status not in ("approved", "rejected", "pending"):
        raise ValueError("Невідомий статус")
    post = db.posts.find_one_and_update(
        {"_id": oid(post_id), "comments._id": oid(comment_id)},
        {"$set": {"comments.$[c].status": status, "comments.$[c].moderated_by": moderator,
                  "comments.$[c].moderated_at": now()}},
        array_filters=[{"c._id": oid(comment_id)}], return_document=ReturnDocument.AFTER)
    if post is None:
        raise LookupError("Коментар не знайдено в цьому пості")
    approved = sum(1 for c in post["comments"] if c["status"] == "approved")
    db.posts.update_one({"_id": post["_id"]}, {"$set": {"statistics.comments_count": approved}})
    cache.invalidate("posts", "stats")
    return status


def notifications(user_id, limit=30):
    return list(db.notifications.find({"user_id": oid(user_id)}).sort("created_at", -1).limit(limit))


def unread_count(user_id):
    return db.notifications.count_documents({"user_id": oid(user_id), "read": False})


def mark_read(user_id):
    return db.notifications.update_many({"user_id": oid(user_id), "read": False},
                                        {"$set": {"read": True, "read_at": now()}}).modified_count


# ------------------------------------------------------------------ геолокація

def near(lng, lat, radius_km=2.0, limit=20):
    return list(db.posts.aggregate([
        {"$geoNear": {"near": {"type": "Point", "coordinates": [lng, lat]}, "distanceField": "distance",
                      "maxDistance": radius_km * 1000, "spherical": True, "query": {"status": "published"}}},
        {"$limit": limit},
        {"$project": {"title": 1, "slug": 1, "location": 1, "distance": {"$round": ["$distance", 0]},
                      "category": 1}},
    ]))


# ------------------------------------------------------------------ статистика (аналітична панель)

@cached("stats:top_authors", ttl=120)
def top_authors(limit=10):
    return list(db.posts.aggregate([
        {"$match": {"status": "published"}},
        {"$group": {"_id": "$author.username", "name": {"$first": "$author.full_name"}, "posts": {"$sum": 1},
                    "views": {"$sum": "$statistics.views"}, "likes": {"$sum": "$statistics.likes"}}},
        {"$sort": {"posts": -1, "views": -1}}, {"$limit": limit}]))


@cached("stats:categories", ttl=120)
def popular_categories():
    return list(db.posts.aggregate([
        {"$match": {"status": "published"}},
        {"$group": {"_id": "$category._id", "name": {"$first": "$category.name"}, "posts": {"$sum": 1},
                    "views": {"$sum": "$statistics.views"}, "comments": {"$sum": "$statistics.comments_count"}}},
        {"$sort": {"posts": -1, "views": -1}}]))


@cached("stats:comments", ttl=120)
def comment_stats():
    r = next(db.posts.aggregate([
        {"$match": {"status": "published"}},
        {"$facet": {
            "totals": [{"$group": {"_id": None, "posts": {"$sum": 1}, "comments": {"$sum": {"$size": "$comments"}}}}],
            "by_status": [{"$unwind": "$comments"}, {"$group": {"_id": "$comments.status", "n": {"$sum": 1}}}],
            "by_depth": [{"$unwind": "$comments"}, {"$group": {"_id": "$comments.depth", "n": {"$sum": 1}}},
                         {"$sort": {"_id": 1}}],
        }}]))
    t = r["totals"][0]
    return {"posts": t["posts"], "comments": t["comments"], "avg": round(t["comments"] / t["posts"], 2),
            "by_status": {x["_id"]: x["n"] for x in r["by_status"]},
            "by_depth": {x["_id"]: x["n"] for x in r["by_depth"]}}


@cached("stats:views", ttl=120)
def views_by_month():
    return list(db.post_views.aggregate([
        {"$group": {"_id": "$month", "views": {"$sum": "$total"}}}, {"$sort": {"_id": 1}}]))


@cached("stats:tags", ttl=120)
def tag_cloud(limit=20):
    return list(db.posts.aggregate([
        {"$match": {"status": "published"}}, {"$unwind": "$tags"},
        {"$group": {"_id": "$tags", "posts": {"$sum": 1}}}, {"$sort": {"posts": -1, "_id": 1}}, {"$limit": limit}]))


def to_json(value):
    """ObjectId і дати -> рядки, щоб відповідь можна було віддати як JSON."""
    if isinstance(value, dict):
        return {k: to_json(v) for k, v in value.items()}
    if isinstance(value, list):
        return [to_json(v) for v in value]
    if isinstance(value, ObjectId):
        return str(value)
    if isinstance(value, datetime):
        return value.isoformat()
    return value


__all__ = ["db", "PyMongoError"]
