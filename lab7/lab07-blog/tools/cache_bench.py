"""Ефект кешування популярних запитів: однакові запити до API без кешу і з кешем.
   docker compose exec web python /tools/cache_bench.py"""
import json
import time
import urllib.request

BASE = "http://localhost:5000/api"
URLS = ["/stats/top-authors", "/stats/categories", "/stats/comments", "/stats/tags",
        "/posts?page=1&size=10", "/posts?page=1&size=10&sort=popular"]
N = 50


def get(path, method="GET"):
    req = urllib.request.Request(BASE + path, method=method)
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read() or "null")


def run(clear_each_time):
    get("/cache", "DELETE")
    t0 = time.perf_counter()
    for _ in range(N):
        for u in URLS:
            if clear_each_time:
                get("/cache", "DELETE")
            get(u)
    return (time.perf_counter() - t0) / (N * len(URLS)) * 1000


no_cache = run(True)
with_cache = run(False)
stats = get("/cache")
print(f"{'Запитів':<28}{N * len(URLS)}")
print(f"{'Без кешу, мс на запит':<28}{no_cache:.2f}")
print(f"{'З кешем, мс на запит':<28}{with_cache:.2f}")
print(f"{'Прискорення':<28}×{no_cache / with_cache:.1f}")
print(f"{'Влучань у кеш (hit rate)':<28}{stats['hit_rate']} %  ({stats['hits']} hits / {stats['misses']} misses)")
print("\nІнвалідація: після лайка статистика і стрічка перераховуються")
post = get("/posts?size=1")["items"][0]
before = get("/cache")["items"]
req = urllib.request.Request(f"{BASE}/posts/{post['_id']}/reactions", data=b'{"type": "like"}', method="POST",
                             headers={"Content-Type": "application/json", "X-User": "nazar_klymchuk"})
urllib.request.urlopen(req).read()
print(f"записів у кеші до лайка: {before}, після: {get('/cache')['items']} (залишились лише незалежні: категорії)")
