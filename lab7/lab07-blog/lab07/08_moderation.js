// Рівень 2. Модерація коментарів: pending (очікує перевірки) → approved (схвалено) / rejected (відхилено)
load("/lab07/lib/common.js");

title("Рівень 2. Модерація коментарів");

step("1. Черга модерації: усі коментарі зі статусом pending (найстаріші першими)");
const queue = () => db.posts.aggregate([
  { $match: { "comments.status": "pending" } },             // індекс ix_comment_status
  { $unwind: "$comments" },
  { $match: { "comments.status": "pending" } },
  { $sort: { "comments.created_at": 1 } },
  { $project: { _id: 0, post: "$title", comment_id: "$comments._id", user: "$comments.author.username",
                text: "$comments.text", created: "$comments.created_at" } }
]).toArray();
let q = queue();
print("У черзі: " + q.length);
tbl(q.slice(0, 6), ["created", "user", "text", "post"]);

// Зміна статусу конкретного коментаря у вбудованому масиві конвеєром оновлення ($map) з перерахунком лічильника
function moderate(commentId, status, moderator) {
  return db.posts.updateOne(
    { "comments._id": commentId },
    [{ $set: {                                                  // конвеєр оновлення: статус + перерахунок лічильника
        comments: { $map: { input: "$comments", in: { $cond: [{ $eq: ["$$this._id", commentId] },
          { $mergeObjects: ["$$this", { status: status, moderated_by: moderator, moderated_at: "$$NOW" }] }, "$$this"] } } } } },
     { $set: { "statistics.comments_count": { $toInt: { $size: { $filter: { input: "$comments", cond: { $eq: ["$$this.status", "approved"] } } } } } } }]
  ).modifiedCount;
}

step("2. Схвалюємо перші три коментарі черги, четвертий — відхиляємо");
q.slice(0, 3).forEach(c => print("approved: " + c.user + " — " + moderate(c.comment_id, "approved", "admin_club")));
print("rejected: " + q[3].user + " — " + moderate(q[3].comment_id, "rejected", "admin_club"));
const p = db.posts.findOne({ "comments._id": q[0].comment_id }, { title: 1, "statistics.comments_count": 1, comments: 1 });
tbl(p.comments.filter(c => c._id.equals(q[0].comment_id)), ["author.username", "status", "moderated_by", "moderated_at"]);

step("3. Інший спосіб: позиційний оператор $[elem] з arrayFilters — масово відхилити рекламні коментарі");
const r = db.posts.updateMany(
  { "comments.text": { $regex: "реклама|заробіток|підписники", $options: "i" } },
  { $set: { "comments.$[spam].status": "rejected", "comments.$[spam].moderated_by": "admin_club" } },
  { arrayFilters: [{ "spam.text": { $regex: "реклама|заробіток|підписники", $options: "i" }, "spam.status": { $ne: "rejected" } }] });
res(r);

step("4. Статистика модерації");
tbl(db.posts.aggregate([
  { $unwind: "$comments" },
  { $group: { _id: "$comments.status", comments: { $sum: 1 } } },
  { $sort: { comments: -1 } }
]));
print("Залишилось у черзі: " + queue().length);

step("5. Читач бачить лише схвалені коментарі ($filter у проєкції)");
tbl(db.posts.aggregate([
  { $match: { _id: p._id } },
  { $project: { _id: 0, title: 1, all: { $size: "$comments" },
                visible: { $size: { $filter: { input: "$comments", cond: { $eq: ["$$this.status", "approved"] } } } } } }
]));
