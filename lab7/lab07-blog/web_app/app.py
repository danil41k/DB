"""Блог спортивного клубу: сторінки (Flask + Jinja) і REST API (api.py). Дані — MongoDB (blog.py)."""
from flask import Flask, Response, abort, flash, g, redirect, render_template, request, url_for

import blog
import charts
from api import api

app = Flask(__name__)
app.secret_key = "sportblog_secret_key"   # навчальний ключ для flash-повідомлень
app.register_blueprint(api)
app.json.ensure_ascii = False             # кирилиця в JSON без \uXXXX


@app.template_filter("date")
def date_filter(value, fmt="%d.%m.%Y"):
    return value.strftime(fmt) if value else ""


@app.before_request
def load_user():
    g.users = blog.users()
    g.user = next((u for u in g.users if u["username"] == request.cookies.get("user")), None)
    g.unread = blog.unread_count(g.user["_id"]) if g.user else 0


def require_user(role=None):
    if not g.user:
        flash("Спочатку оберіть користувача у правому верхньому куті")
        abort(redirect(url_for("index")))
    if role and g.user["role"] not in role:
        flash("Ця дія доступна лише ролям: " + ", ".join(role))
        abort(redirect(url_for("index")))


@app.route("/login-as", methods=["GET", "POST"])
def login_as():
    """Перемикання користувача (навчальний режим без паролів): форма у шапці або посилання ?username=&next="""
    values = request.form if request.method == "POST" else request.args
    response = redirect(values.get("next") or url_for("index"))
    response.set_cookie("user", values.get("username", ""), max_age=30 * 24 * 3600)
    return response


@app.route("/")
def index():
    return render_template("index.html", categories=blog.categories(), tags=blog.all_tags())


@app.route("/post/<slug>")
def post(slug):
    p = blog.get_post(slug)
    if not p or (p["status"] != "published" and not g.user):
        abort(404)
    show_all = bool(g.user and g.user["role"] == "admin")
    my_reaction = None
    if g.user:
        if g.user["_id"] in p.get("reactions", {}).get("likes", []):
            my_reaction = "like"
        elif g.user["_id"] in p.get("reactions", {}).get("dislikes", []):
            my_reaction = "dislike"
    return render_template("post.html", post=p, tree=blog.comment_tree(p["comments"], show_all),
                           pending=sum(1 for c in p["comments"] if c["status"] == "pending"), my_reaction=my_reaction)


@app.post("/post/<slug>/comment")
def comment(slug):
    require_user()
    p = blog.get_post(slug) or abort(404)
    try:
        c = blog.add_comment(p["_id"], g.user, request.form.get("text", ""), request.form.get("parent_id") or None)
        flash("Коментар опубліковано" if c["status"] == "approved" else "Коментар надіслано на модерацію")
    except ValueError as e:
        flash(str(e))
    return redirect(url_for("post", slug=slug) + "#comments")


@app.route("/new", methods=["GET", "POST"])
def new_post():
    require_user(("author", "admin"))
    if request.method == "POST":
        try:
            p = blog.create_post(request.form, g.user)
            flash("Пост створено")
            return redirect(url_for("post", slug=p["slug"]))
        except (ValueError, blog.PyMongoError) as e:
            flash("Пост не збережено: " + str(e).split(",")[0])
    return render_template("post_form.html", post=None, categories=blog.categories(), form=request.form)


@app.route("/post/<slug>/edit", methods=["GET", "POST"])
def edit_post(slug):
    require_user(("author", "admin"))
    p = blog.get_post(slug) or abort(404)
    if request.method == "POST":
        cat = next((c for c in blog.categories() if c["_id"] == request.form["category"]), None)
        changes = {"title": request.form["title"].strip(), "content": request.form["content"].strip(),
                   "tags": [t.strip().lower() for t in request.form.get("tags", "").replace(",", " ").split() if t.strip()][:10],
                   "category": {"_id": cat["_id"], "name": cat["name"]}}
        try:
            v = blog.edit_post(p["_id"], changes, g.user["username"], request.form.get("comment", ""))
            flash(f"Збережено, поточна версія {v}")
            return redirect(url_for("post", slug=slug))
        except (ValueError, blog.PyMongoError) as e:
            flash("Не збережено: " + str(e).split(",")[0])
    return render_template("post_form.html", post=p, categories=blog.categories(), form=request.form)


@app.route("/post/<slug>/history", methods=["GET", "POST"])
def history(slug):
    p = blog.get_post(slug) or abort(404)
    if request.method == "POST":
        require_user(("author", "admin"))
        v = blog.restore(p["_id"], request.form["version"], g.user["username"])
        flash(f"Відновлено версію {request.form['version']}, поточна версія {v}")
        return redirect(url_for("history", slug=slug))
    return render_template("history.html", post=p, versions=blog.history(p["_id"]))


@app.route("/moderation", methods=["GET", "POST"])
def moderation():
    require_user(("admin",))
    if request.method == "POST":
        blog.moderate(request.form["post_id"], request.form["comment_id"], request.form["status"], g.user["username"])
        flash("Статус коментаря змінено")
        return redirect(url_for("moderation"))
    return render_template("moderation.html", queue=blog.moderation_queue(), stats=blog.comment_stats())


@app.route("/notifications", methods=["GET", "POST"])
def notifications():
    require_user()
    if request.method == "POST":
        flash(f"Позначено прочитаними: {blog.mark_read(g.user['_id'])}")
        return redirect(url_for("notifications"))
    return render_template("notifications.html", items=blog.notifications(g.user["_id"]))


@app.route("/map")
def map_page():
    return render_template("map.html")


@app.route("/analytics")
def analytics():
    return render_template("analytics.html", authors=blog.top_authors(), categories=blog.popular_categories(),
                           comments=blog.comment_stats())


@app.route("/charts/<name>.png")
def chart(name):
    if name not in charts.CHARTS:
        abort(404)
    return Response(charts.render(name), mimetype="image/png")


@app.route("/api-docs")
def api_docs():
    return render_template("api_docs.html")


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, threaded=True)
