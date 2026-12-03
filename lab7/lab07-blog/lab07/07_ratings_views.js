// Рівень 2. Рейтинг (лайки / дизлайки) і статистика переглядів з інкрементацією
load("/lab07/lib/common.js");

title("Рівень 2. Рейтинг і перегляди");

const post = db.posts.findOne({ title: "Йога для здоров'я спини: шість асан" });
const user = db.users.findOne({ username: "taras_shevchuk" });
const show = () => tbl(db.posts.find({ _id: post._id },
  { title: 1, "statistics.likes": 1, "statistics.dislikes": 1, "statistics.views": 1 }),
  ["title", "statistics.likes", "statistics.dislikes", "statistics.views"]);

// Реакція — одна на користувача: id зберігаються в масивах reactions.likes / reactions.dislikes.
// Умова в фільтрі гарантує, що лічильник зміниться лише тоді, коли реакції ще не було (атомарно, без гонок).
function react(postId, userId, kind) {          // kind: "like" | "dislike"
  const mine = kind === "like" ? "likes" : "dislikes", other = kind === "like" ? "dislikes" : "likes";
  // 1) якщо стояла протилежна реакція — прибираємо її
  db.posts.updateOne({ _id: postId, ["reactions." + other]: userId },
    { $pull: { ["reactions." + other]: userId }, $inc: { ["statistics." + other]: -1 } });
  // 2) ставимо нову, лише якщо її ще немає
  return db.posts.updateOne({ _id: postId, ["reactions." + mine]: { $ne: userId } },
    { $addToSet: { ["reactions." + mine]: userId }, $inc: { ["statistics." + mine]: 1 } }).modifiedCount;
}

step("1. Початковий стан");
db.posts.updateOne({ _id: post._id }, { $pull: { "reactions.likes": user._id, "reactions.dislikes": user._id } });
db.posts.updateOne({ _id: post._id }, [{ $set: { "statistics.likes": { $size: "$reactions.likes" },
                                               "statistics.dislikes": { $size: "$reactions.dislikes" } } }]);
show();

step("2. Тарас ставить лайк (двічі — другий не рахується)");
print("перший лайк змінив документів: " + react(post._id, user._id, "like"));
print("другий лайк змінив документів: " + react(post._id, user._id, "like"));
show();

step("3. Тарас передумав — дизлайк замінює лайк");
react(post._id, user._id, "dislike");
show();

step("4. Рейтинг постів: частка лайків серед усіх голосів (лише пости з 3+ голосами)");
tbl(db.posts.aggregate([
  { $match: { status: "published" } },
  { $set: { votes: { $add: ["$statistics.likes", "$statistics.dislikes"] } } },
  { $match: { votes: { $gte: 3 } } },
  { $set: { rating: { $round: [{ $multiply: [{ $divide: ["$statistics.likes", "$votes"] }, 100] }, 0] } } },
  { $sort: { rating: -1, votes: -1 } },
  { $limit: 6 },
  { $project: { _id: 0, title: 1, likes: "$statistics.likes", dislikes: "$statistics.dislikes", "rating %": "$rating" } }
]), ["title", "likes", "dislikes", "rating %"]);

step("5. Перегляд: $inc лічильника в пості + патерн Bucket (документ за місяць з лічильниками по днях)");
function view(postId, when) {
  const month = when.toISOString().slice(0, 7), day = when.toISOString().slice(8, 10);
  db.posts.updateOne({ _id: postId }, { $inc: { "statistics.views": 1 } });
  db.post_views.updateOne({ post_id: postId, month: month },
                          { $inc: { ["days." + day]: 1, total: 1 } }, { upsert: true });   // новий місяць — новий bucket
}
for (let i = 0; i < 5; i++) view(post._id, new Date("2026-12-02T10:00:00Z"));
show();
tbl(db.post_views.find({ post_id: post._id }, { _id: 0, month: 1, total: 1, days: 1 }).sort({ month: -1 }).limit(2)
      .toArray().map(b => ({ month: b.month, total: b.total, days: Object.entries(b.days).map(([k, v]) => k + ":" + v).join(" ") })));

step("6. Перегляди всього блогу по місяцях (з bucket-колекції, без сканування постів)");
tbl(db.post_views.aggregate([
  { $group: { _id: "$month", views: { $sum: "$total" }, posts: { $sum: 1 } } },
  { $sort: { _id: 1 } }
]));

step("7. Топ-5 найпопулярніших постів (індекс ix_views)");
tbl(db.posts.find({ status: "published" }, { _id: 0, title: 1, "statistics.views": 1 }).sort({ "statistics.views": -1 }).limit(5),
    ["title", "statistics.views"]);
