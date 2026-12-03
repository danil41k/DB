// Рівень 3. Сповіщення авторам про нові коментарі під їхніми постами
load("/lab07/lib/common.js");

title("Рівень 3. Сповіщення");

// Новий коментар і сповіщення автору створюються в одній транзакції.
// Автор не отримує сповіщення про власні коментарі; на відповідь отримує сповіщення ще й автор батьківського коментаря.
function addComment(postId, user, text, parentId) {
  const session = db.getMongo().startSession();
  let comment;
  try {
    session.withTransaction(() => {
      const sdb = session.getDatabase(db.getName());
      const post = sdb.posts.findOne({ _id: postId }, { title: 1, author: 1, comments: 1 });
      const parent = parentId ? post.comments.find(c => c._id.equals(parentId)) : null;
      const _id = new ObjectId();
      comment = { _id, parent_id: parent ? parent._id : null, path: parent ? parent.path + "/" + _id : String(_id),
                  depth: NumberInt(parent ? parent.depth + 1 : 0), author: { user_id: user._id, username: user.username },
                  text, status: "pending", created_at: new Date() };
      sdb.posts.updateOne({ _id: postId }, { $push: { comments: comment } });
      const notify = [];
      if (!post.author.user_id.equals(user._id))
        notify.push({ user_id: post.author.user_id, type: "comment",
                      message: user.username + " прокоментував «" + post.title + "»" });
      if (parent && !parent.author.user_id.equals(user._id) && !parent.author.user_id.equals(post.author.user_id))
        notify.push({ user_id: parent.author.user_id, type: "reply",
                      message: user.username + " відповів на ваш коментар до «" + post.title + "»" });
      notify.forEach(n => sdb.notifications.insertOne(Object.assign(n, { post_id: postId, comment_id: _id, read: false, created_at: new Date() })));
    });
  } finally { session.endSession(); }
  return comment;
}

const author = db.users.findOne({ username: "k_moroz" });
const reader = db.users.findOne({ username: "iryna_sydoruk" });
const reader2 = db.users.findOne({ username: "oleg_savchuk" });
const unread = id => db.notifications.countDocuments({ user_id: id, read: false });

step("1. Непрочитані сповіщення авторів (лічильник «дзвіночка»)");
tbl(db.notifications.aggregate([
  { $match: { read: false } },
  { $group: { _id: "$user_id", unread: { $sum: 1 }, last: { $max: "$created_at" } } },
  { $lookup: { from: "users", localField: "_id", foreignField: "_id", as: "u" } },
  { $project: { _id: 0, user: { $first: "$u.full_name" }, unread: 1, last: 1 } },
  { $sort: { unread: -1 } }
]), ["user", "unread", "last"]);

step("2. Ірина коментує пост Катерини, Олег відповідає Ірині");
const post = db.posts.findOne({ "author.user_id": author._id, status: "published" }, { title: 1 });
print("Непрочитаних у Катерини до: " + unread(author._id) + ", в Ірини: " + unread(reader._id));
const c1 = addComment(post._id, reader, "Чи можна замінити сироватковий білок рослинним?");
addComment(post._id, reader2, "Можна, я так роблю вже пів року.", c1._id);
print("Непрочитаних у Катерини після: " + unread(author._id) + ", в Ірини: " + unread(reader._id));

step("3. Стрічка сповіщень Катерини (останні 5)");
tbl(db.notifications.find({ user_id: author._id }, { _id: 0, type: 1, message: 1, read: 1, created_at: 1 })
      .sort({ created_at: -1 }).limit(5), ["created_at", "type", "read", "message"]);

step("4. Позначити все прочитаним (read_at запускає TTL: прочитані видаляються через 30 днів)");
res(db.notifications.updateMany({ user_id: author._id, read: false }, { $set: { read: true, read_at: new Date() } }));
print("Непрочитаних у Катерини: " + unread(author._id));

step("5. Сповіщення в реальному часі: Change Stream на колекції notifications");
const cs = db.notifications.watch([{ $match: { operationType: "insert" } }]);
addComment(post._id, reader2, "Дякую за статтю, дуже корисно!");
let ev = null;
for (let i = 0; i < 20 && !ev; i++) { ev = cs.tryNext(); if (!ev) sleep(200); }
cs.close();
print(ev ? "Отримано подію insert: «" + ev.fullDocument.message + "» для user_id …" + String(ev.fullDocument.user_id).slice(-6)
         : "Подію не отримано");
