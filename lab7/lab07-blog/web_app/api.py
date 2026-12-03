"""RESTful API блогу: JSON, HTTP-методи відповідають діям, коди відповіді — стандартні (200, 201, 400, 404).
Поточний користувач для операцій запису передається заголовком X-User (username)."""
from flask import Blueprint, jsonify, request

import blog
from cache import cache

api = Blueprint("api", __name__, url_prefix="/api")


def current_user():
    user = blog.get_user(request.headers.get("X-User") or request.cookies.get("user") or "")
    if not user:
        raise PermissionError("Вкажіть користувача заголовком X-User")
    return user


@api.errorhandler(PermissionError)
def forbidden(e):
    return jsonify(error=str(e)), 401


@api.errorhandler(ValueError)
def bad_request(e):
    return jsonify(error=str(e)), 400


@api.errorhandler(LookupError)
def missing(e):
    return jsonify(error=str(e)), 404


@api.errorhandler(blog.PyMongoError)
def db_error(e):
    return jsonify(error="Помилка бази даних: " + str(e).split(",")[0]), 400


def not_found():
    return jsonify(error="Не знайдено"), 404


# ------------------------------------------------------------------ пости

@api.get("/posts")
def posts():
    """GET /api/posts?page=1&size=10&q=текст&tags=сон,розтяжка&tag_mode=all|any&category=yoga&author=o_lisova&sort=new|popular|liked"""
    tags = tuple(t for t in request.args.get("tags", "").split(",") if t)
    data = blog.list_posts(page=max(1, request.args.get("page", 1, type=int)),
                           size=min(50, request.args.get("size", 10, type=int)),
                           q=request.args.get("q", "").strip(), tags=tags,
                           tag_mode=request.args.get("tag_mode", "all"),
                           category=request.args.get("category", ""), author=request.args.get("author", ""),
                           sort=request.args.get("sort", "new"))
    return jsonify(blog.to_json(data))


@api.post("/posts")
def create_post():
    post = blog.create_post(request.get_json(force=True), current_user())
    return jsonify(blog.to_json({"_id": post["_id"], "slug": post["slug"]})), 201


@api.get("/posts/<slug>")
def get_post(slug):
    post = blog.get_post(slug)
    if not post:
        return not_found()
    post.pop("reactions", None)
    post["comments"] = blog.comment_tree(post["comments"])
    return jsonify(blog.to_json(post))


@api.put("/posts/<post_id>")
def edit_post(post_id):
    """Редагування з версіонуванням: тіло {title, content, excerpt, tags, comment}"""
    user = current_user()
    data = request.get_json(force=True)
    changes = {k: data[k] for k in ("title", "content", "excerpt", "tags") if k in data}
    version = blog.edit_post(post_id, changes, user["username"], data.get("comment", ""))
    return jsonify(version=version)


@api.get("/posts/<post_id>/history")
def history(post_id):
    return jsonify(blog.to_json(blog.history(post_id)))


@api.post("/posts/<post_id>/restore/<int:version>")
def restore(post_id, version):
    return jsonify(version=blog.restore(post_id, version, current_user()["username"]))


@api.post("/posts/<post_id>/view")
def view(post_id):
    blog.add_view(post_id)
    return "", 204


@api.post("/posts/<post_id>/reactions")
def react(post_id):
    """Тіло {"type": "like" | "dislike"}"""
    kind = request.get_json(force=True).get("type")
    if kind not in ("like", "dislike"):
        raise ValueError("type має бути like або dislike")
    return jsonify(blog.react(post_id, current_user()["_id"], kind))


@api.post("/posts/<post_id>/comments")
def comment(post_id):
    """Тіло {"text": "...", "parent_id": "<id коментаря або null>"}"""
    data = request.get_json(force=True)
    c = blog.add_comment(post_id, current_user(), data.get("text", ""), data.get("parent_id"))
    return jsonify(blog.to_json(c)), 201


@api.patch("/posts/<post_id>/comments/<comment_id>")
def moderate(post_id, comment_id):
    """Модерація (лише admin): тіло {"status": "approved" | "rejected"}"""
    user = current_user()
    if user["role"] != "admin":
        return jsonify(error="Модерувати може лише адміністратор"), 403
    return jsonify(status=blog.moderate(post_id, comment_id, request.get_json(force=True).get("status"), user["username"]))


@api.get("/moderation")
def moderation():
    return jsonify(blog.to_json(blog.moderation_queue()))


@api.get("/posts/near")
def near():
    """GET /api/posts/near?lat=50.7472&lng=25.3254&radius=2 (км)"""
    return jsonify(blog.to_json(blog.near(request.args.get("lng", type=float), request.args.get("lat", type=float),
                                          request.args.get("radius", 2.0, type=float))))


# ------------------------------------------------------------------ довідники, сповіщення, статистика

@api.get("/categories")
def categories():
    return jsonify(blog.to_json(blog.categories()))


@api.get("/tags")
def tags():
    return jsonify(blog.to_json(blog.tag_cloud(50)))


@api.get("/users")
def users():
    return jsonify(blog.to_json(blog.users()))


@api.get("/notifications")
def notifications():
    user = current_user()
    return jsonify(unread=blog.unread_count(user["_id"]), items=blog.to_json(blog.notifications(user["_id"])))


@api.post("/notifications/read")
def notifications_read():
    return jsonify(marked=blog.mark_read(current_user()["_id"]))


@api.get("/stats/<name>")
def stats(name):
    funcs = {"top-authors": blog.top_authors, "categories": blog.popular_categories,
             "comments": blog.comment_stats, "views": blog.views_by_month, "tags": blog.tag_cloud}
    if name not in funcs:
        return not_found()
    return jsonify(blog.to_json(funcs[name]()))


@api.get("/cache")
def cache_stats():
    return jsonify(cache.stats())


@api.delete("/cache")
def cache_clear():
    cache.invalidate("")
    return jsonify(cleared=True)
