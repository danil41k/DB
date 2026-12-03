"""Кешування популярних запитів у пам'яті вебзастосунку.

Ключ кешу — назва запиту + його параметри. Кожен запис живе ttl секунд (TTL).
Коли дані змінюються (новий пост, коментар, лайк, модерація), застосунок викликає invalidate()
з префіксом — і всі залежні записи видаляються, тож користувач не бачить застарілих даних.
Кількість записів обмежена: при переповненні видаляється найстаріший (LRU).
"""
import threading
import time
from collections import OrderedDict
from functools import wraps


class TTLCache:

    def __init__(self, max_items=200):
        self.max_items = max_items
        self.items = OrderedDict()          # ключ -> (час завершення, значення)
        self.lock = threading.Lock()
        self.hits = 0
        self.misses = 0

    def get(self, key):
        with self.lock:
            item = self.items.get(key)
            if item is None or item[0] < time.time():
                self.misses += 1
                self.items.pop(key, None)
                return None
            self.items.move_to_end(key)     # нещодавно використаний
            self.hits += 1
            return item[1]

    def set(self, key, value, ttl):
        with self.lock:
            self.items[key] = (time.time() + ttl, value)
            self.items.move_to_end(key)
            while len(self.items) > self.max_items:
                self.items.popitem(last=False)

    def invalidate(self, *prefixes):
        with self.lock:
            for key in [k for k in self.items if k.startswith(prefixes)]:
                del self.items[key]

    def stats(self):
        total = self.hits + self.misses
        return {
            "items": len(self.items),
            "hits": self.hits,
            "misses": self.misses,
            "hit_rate": round(self.hits / total * 100, 1) if total else 0.0,
            "keys": list(self.items.keys())[-10:],
        }


cache = TTLCache()


def cached(prefix, ttl=60):
    """Декоратор: результат функції кешується за її аргументами."""
    def decorator(func):
        @wraps(func)
        def wrapper(*args, **kwargs):
            key = prefix + ":" + repr(args) + repr(sorted(kwargs.items()))
            value = cache.get(key)
            if value is None:
                value = func(*args, **kwargs)
                cache.set(key, value, ttl)
            return value
        wrapper.uncached = func
        return wrapper
    return decorator
