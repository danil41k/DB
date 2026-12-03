"""Демонстрація REST API без браузера і без curl на комп'ютері:
   docker compose exec web python /tools/api_demo.py
Виконує типовий сценарій: список → пошук → пост → лайк → коментар → модерація → сповіщення → редагування → історія."""
import json
import urllib.parse
import urllib.request

BASE = "http://localhost:5000/api"


def call(method, path, user=None, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if user:
        req.add_header("X-User", user)
    try:
        with urllib.request.urlopen(req) as r:
            status, raw = r.status, r.read()
    except urllib.error.HTTPError as e:
        status, raw = e.code, e.read()
    result = json.loads(raw) if raw else None
    print(f"\n{method} {urllib.parse.unquote(path)}" + (f"   [X-User: {user}]" if user else "") + f"  →  HTTP {status}")
    return result


def show(obj, limit=600):
    text = json.dumps(obj, ensure_ascii=False, indent=1)
    print(text if len(text) <= limit else text[:limit] + "\n …")


r = call("GET", "/posts?page=2&size=3&sort=popular")
show({"total": r["total"], "page": r["page"], "pages": r["pages"], "items": [p["title"] for p in r["items"]]})

r = call("GET", "/posts?" + urllib.parse.urlencode({"tags": "сон,розтяжка", "tag_mode": "all"}))
show([f'{p["title"]}  {p["tags"]}' for p in r["items"]])

r = call("GET", "/posts?" + urllib.parse.urlencode({"q": "дихання", "size": 3}))
show([p["title"] for p in r["items"]])

post = call("GET", "/posts/" + r["items"][0]["slug"])
show({k: post[k] for k in ("_id", "title", "version", "statistics")} | {"comments (дерево)": len(post["comments"])})
pid = post["_id"]

show(call("POST", f"/posts/{pid}/reactions", "maria_koval", {"type": "like"}))
show(call("POST", f"/posts/{pid}/reactions", "maria_koval", {"type": "like"}))     # повторний лайк не рахується
new_comment = call("POST", f"/posts/{pid}/comments", "andrii_melnyk", {"text": "Дякую! Спробую на вихідних."})
show(new_comment)
show(call("POST", f"/posts/{pid}/comments", "andrii_melnyk", {"text": "x"}))       # 400 — надто короткий
show(call("POST", f"/posts/{pid}/reactions", None, {"type": "like"}))              # 401 — без користувача

queue = call("GET", "/moderation")
print(f"у черзі: {len(queue)}")
cid = new_comment["_id"]
print("новий коментар у черзі:", any(c["comment"]["_id"] == cid for c in queue))
show(call("PATCH", f"/posts/{pid}/comments/{cid}", "andrii_melnyk", {"status": "approved"}))   # 403 — не адмін
show(call("PATCH", f"/posts/{pid}/comments/{cid}", "admin_club", {"status": "approved"}))
show(call("PATCH", f"/posts/{pid}/comments/{queue[0]['comment']['_id'] if queue[0]['post_id'] != pid else '0' * 24}",
          "admin_club", {"status": "approved"}))                                               # 404 — коментар з іншого посту

n = call("GET", "/notifications", post["author"]["username"])
show({"unread": n["unread"], "останнє": n["items"][0]["message"]})

base = post["title"].removesuffix(" (оновлено)")
new_title = base if post["title"].endswith(" (оновлено)") else base + " (оновлено)"   # при повторному запуску — назад
show(call("PUT", f"/posts/{pid}", post["author"]["username"], {"title": new_title, "comment": "демо API"}))
show([{"version": v["version"], "title": v["snapshot"]["title"], "by": v["edited_by"]} for v in call("GET", f"/posts/{pid}/history")][:2])

show(call("GET", "/posts/near?lat=50.7612&lng=25.3010&radius=0.5"), 400)
show(call("GET", "/stats/top-authors"), 400)
show(call("GET", "/cache"))
