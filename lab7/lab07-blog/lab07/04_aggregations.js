// Крок 5. Агрегаційні запити: топ-10 авторів, популярні категорії, статистика коментарів
load("/lab07/lib/common.js");

title("Крок 5. Агрегаційні запити");

step("1. Топ-10 авторів за кількістю опублікованих постів");
tbl(db.posts.aggregate([
  { $match: { status: "published" } },
  { $group: { _id: "$author.user_id", author: { $first: "$author.full_name" }, posts: { $sum: 1 },
              views: { $sum: "$statistics.views" }, likes: { $sum: "$statistics.likes" } } },
  { $sort: { posts: -1, views: -1 } },
  { $limit: 10 },
  { $project: { _id: 0, author: 1, posts: 1, views: 1, likes: 1 } }
]), ["author", "posts", "views", "likes"]);

step("2. Популярні категорії: кількість постів, перегляди, середня кількість коментарів");
tbl(db.posts.aggregate([
  { $match: { status: "published" } },
  { $group: { _id: "$category._id", category: { $first: "$category.name" }, posts: { $sum: 1 },
              views: { $sum: "$statistics.views" }, avg_comments: { $avg: "$statistics.comments_count" } } },
  { $sort: { views: -1 } },
  { $project: { _id: 0, category: 1, posts: 1, views: 1, avg_comments: { $round: ["$avg_comments", 1] } } }
]), ["category", "posts", "views", "avg_comments"]);

step("3. Статистика коментарів: загальна кількість, за статусами, середня на пост");
tbl(db.posts.aggregate([
  { $match: { status: "published" } },
  { $facet: {
      totals: [{ $group: { _id: null, posts: { $sum: 1 }, comments: { $sum: { $size: "$comments" } } } }],
      by_status: [{ $unwind: "$comments" }, { $group: { _id: "$comments.status", n: { $sum: 1 } } }],
      max: [{ $project: { title: 1, n: { $size: "$comments" } } }, { $sort: { n: -1 } }, { $limit: 1 }]
  } },
  { $project: {
      posts: { $first: "$totals.posts" },
      comments: { $first: "$totals.comments" },
      avg_per_post: { $round: [{ $divide: [{ $first: "$totals.comments" }, { $first: "$totals.posts" }] }, 2] },
      approved: { $first: { $filter: { input: "$by_status", cond: { $eq: ["$$this._id", "approved"] } } } },
      pending: { $first: { $filter: { input: "$by_status", cond: { $eq: ["$$this._id", "pending"] } } } },
      rejected: { $first: { $filter: { input: "$by_status", cond: { $eq: ["$$this._id", "rejected"] } } } },
      most_commented: { $concat: [{ $first: "$max.title" }, " (", { $toString: { $first: "$max.n" } }, ")"] }
  } },
  { $set: { approved: "$approved.n", pending: "$pending.n", rejected: "$rejected.n" } }
]), ["posts", "comments", "avg_per_post", "approved", "pending", "rejected", "most_commented"]);

step("4. Найактивніші коментатори (усі рівні вкладеності)");
tbl(db.posts.aggregate([
  { $unwind: "$comments" },
  { $match: { "comments.status": "approved" } },
  { $group: { _id: "$comments.author.username", comments: { $sum: 1 },
              replies: { $sum: { $cond: [{ $gt: ["$comments.depth", 0] }, 1, 0] } } } },
  { $sort: { comments: -1 } },
  { $limit: 5 }
]));

step("5. Публікації по місяцях");
tbl(db.posts.aggregate([
  { $match: { status: "published" } },
  { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$published_at" } }, posts: { $sum: 1 } } },
  { $sort: { _id: 1 } }
]));

step("План: топ авторів використовує індекс ix_status_date");
print(planStats(db.posts.find({ status: "published" }).sort({ published_at: -1 }).explain("executionStats")).plan);
