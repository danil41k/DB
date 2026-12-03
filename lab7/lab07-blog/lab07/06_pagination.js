// Рівень 2. Пагінація списку постів через агрегаційний pipeline
load("/lab07/lib/common.js");

title("Рівень 2. Пагінація");

// Одна сторінка + загальна кількість за ОДИН запит: $facet ділить потік на дві гілки
function page(n, size, filter) {
  return db.posts.aggregate([
    { $match: Object.assign({ status: "published" }, filter || {}) },
    { $sort: { published_at: -1, _id: -1 } },
    { $facet: {
        meta: [{ $count: "total" }],
        items: [{ $skip: (n - 1) * size }, { $limit: size },
                { $project: { _id: 0, title: 1, author: "$author.full_name", published_at: 1, views: "$statistics.views" } }]
    } },
    { $project: { items: 1, total: { $first: "$meta.total" } } },
    { $set: { page: n, size: size, pages: { $ceil: { $divide: ["$total", size] } } } }
  ]).next();
}

step("1. Сторінка 1 з 10 постів ($facet: дані + загальна кількість)");
let p = page(1, 10);
print("Сторінка " + p.page + " з " + p.pages + ", усього постів: " + p.total);
tbl(p.items, ["published_at", "title", "author", "views"]);

step("2. Сторінка 3");
p = page(3, 10);
print("Сторінка " + p.page + " з " + p.pages);
tbl(p.items, ["published_at", "title", "author", "views"]);

step("3. Пагінація з фільтром: категорія «Харчування», по 4 на сторінку");
p = page(2, 4, { "category._id": "kharchuvannia" });
print("Сторінка " + p.page + " з " + p.pages + ", постів у категорії: " + p.total);
tbl(p.items, ["published_at", "title"]);

step("4. Курсорна (keyset) пагінація: наступна сторінка після останнього елемента, без $skip");
// Для великих колекцій $skip перебирає всі пропущені документи; курсор використовує індекс одразу з потрібного місця
const first = db.posts.find({ status: "published" }, { title: 1, published_at: 1 }).sort({ published_at: -1, _id: -1 }).limit(5).toArray();
const last = first[first.length - 1];
const next = db.posts.find({ status: "published", $or: [
  { published_at: { $lt: last.published_at } },
  { published_at: last.published_at, _id: { $lt: last._id } }
] }, { title: 1, published_at: 1 }).sort({ published_at: -1, _id: -1 }).limit(5).toArray();
print("Остання на сторінці 1: " + d(last.published_at) + " " + last.title);
tbl(next, ["published_at", "title"]);

step("5. Порівняння: $skip проти курсора на сторінці 5 (по 10)");
const viaSkip = planStats(db.posts.find({ status: "published" }).sort({ published_at: -1 }).skip(40).limit(10).explain("executionStats"));
const cursorDate = db.posts.find({ status: "published" }).sort({ published_at: -1 }).skip(39).limit(1).next().published_at;
const viaCursor = planStats(db.posts.find({ status: "published", published_at: { $lt: cursorDate } }).sort({ published_at: -1 }).limit(10).explain("executionStats"));
tbl([Object.assign({ method: "skip(40).limit(10)" }, viaSkip), Object.assign({ method: "published_at < курсор" }, viaCursor)]);
