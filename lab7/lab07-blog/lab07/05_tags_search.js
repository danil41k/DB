// Рівень 2. Система тегів (пошук за кількома тегами) і повнотекстовий пошук за назвою та змістом
load("/lab07/lib/common.js");

title("Рівень 2. Теги і повнотекстовий пошук");

step("1. Хмара тегів: частота кожного тегу серед опублікованих постів");
tbl(db.posts.aggregate([
  { $match: { status: "published" } },
  { $unwind: "$tags" },
  { $group: { _id: "$tags", posts: { $sum: 1 } } },
  { $sort: { posts: -1, _id: 1 } },
  { $limit: 12 }
]));

step("2. Пост має УСІ теги ($all): «техніка» і «початківцям»");
tbl(db.posts.find({ status: "published", tags: { $all: ["техніка", "початківцям"] } }, { title: 1, tags: 1 }));

step("3. Пост має ХОЧА Б ОДИН тег ($in): «сон», «розтяжка», «масаж»");
tbl(db.posts.find({ status: "published", tags: { $in: ["сон", "розтяжка", "масаж"] } }, { title: 1, tags: 1 }).limit(8));

step("4. Ранжування за кількістю збігів тегів (як «схожі пости»)");
const wanted = ["сила", "техніка", "травми", "спина"];
tbl(db.posts.aggregate([
  { $match: { status: "published", tags: { $in: wanted } } },
  { $set: { matched: { $setIntersection: ["$tags", wanted] } } },
  { $set: { score: { $size: "$matched" } } },
  { $sort: { score: -1, "statistics.views": -1 } },
  { $limit: 6 },
  { $project: { _id: 0, title: 1, matched: 1, score: 1 } }
]), ["title", "matched", "score"]);

step("5. Повнотекстовий пошук ($text): «розтяжка сон»");
tbl(db.posts.find({ $text: { $search: "розтяжка сон" }, status: "published" },
                  { title: 1, score: { $meta: "textScore" } }).sort({ score: { $meta: "textScore" } }).limit(6).toArray()
      .map(p => ({ title: p.title, score: +p.score.toFixed(2) })));

step("6. Пошук фрази в лапках і виключення слова: \"сім-вісім годин\" -кросфіт");
tbl(db.posts.find({ $text: { $search: "\"сім-вісім годин\" -кросфіт" } }, { title: 1, "category.name": 1 }).limit(5),
    ["title", "category.name"]);

step("7. Пошук за частиною слова (регулярний вираз без урахування регістру) у назві: «бокс»");
tbl(db.posts.find({ title: { $regex: "бокс", $options: "i" } }, { title: 1 }));

step("8. Комбінація: текст + теги + категорія");
tbl(db.posts.find({ $text: { $search: "тренування" }, tags: "початківцям", "category._id": "trenuvannia" },
                  { title: 1, tags: 1 }));

step("План пошуку за тегами використовує multikey-індекс");
print(planStats(db.posts.find({ tags: { $all: ["техніка", "початківцям"] } }).explain("executionStats")).plan);
