"""Графіки для аналітичної панелі (matplotlib -> PNG). Дані беруться з агрегаційних запитів blog.py."""
import io

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

import blog
from cache import cached

BLUE = "#1f5fa8"
plt.rcParams.update({"font.size": 10, "axes.spines.top": False, "axes.spines.right": False})


def to_png(fig):
    buf = io.BytesIO()
    fig.tight_layout()
    fig.savefig(buf, format="png", dpi=110)
    plt.close(fig)
    return buf.getvalue()


def views_by_month():
    data = blog.views_by_month()
    fig, ax = plt.subplots(figsize=(4.8, 3.2))
    ax.plot([d["_id"] for d in data], [d["views"] for d in data], marker="o", color=BLUE)
    ax.fill_between(range(len(data)), [d["views"] for d in data], alpha=0.12, color=BLUE)
    ax.set_title("Перегляди по місяцях")
    ax.grid(axis="y", alpha=0.3)
    return to_png(fig)


def categories():
    data = blog.popular_categories()
    fig, ax = plt.subplots(figsize=(4.8, 3.3))
    names = [d["name"] for d in data][::-1]
    ax.barh(names, [d["posts"] for d in data][::-1], color=BLUE)
    ax.set_title("Пости за категоріями")
    ax.set_xlabel("кількість постів")
    return to_png(fig)


def authors():
    data = blog.top_authors()
    fig, ax = plt.subplots(figsize=(4.8, 3.3))
    names = [d["name"] for d in data][::-1]
    ax.barh(names, [d["views"] for d in data][::-1], color="#2e7d32")
    ax.set_title("Автори: сумарні перегляди")
    return to_png(fig)


def comments():
    data = blog.comment_stats()["by_status"]
    labels = {"approved": "схвалено", "pending": "очікує", "rejected": "відхилено"}
    colors = {"approved": "#2e7d32", "pending": "#f9a825", "rejected": "#c62828"}
    keys = [k for k in ("approved", "pending", "rejected") if k in data]
    fig, ax = plt.subplots(figsize=(4.8, 3.2))
    ax.pie([data[k] for k in keys], labels=[f"{labels[k]} ({data[k]})" for k in keys],
           colors=[colors[k] for k in keys], startangle=90, wedgeprops={"width": 0.45})
    ax.set_title("Коментарі за статусом")
    return to_png(fig)


def tags():
    data = blog.tag_cloud(12)
    fig, ax = plt.subplots(figsize=(4.8, 3.2))
    ax.barh([d["_id"] for d in data][::-1], [d["posts"] for d in data][::-1], color="#6a1b9a")
    ax.set_title("Популярні теги")
    return to_png(fig)


CHARTS = {"views": views_by_month, "categories": categories, "authors": authors, "comments": comments, "tags": tags}


@cached("stats:chart", ttl=120)
def render(name):
    return CHARTS[name]()
