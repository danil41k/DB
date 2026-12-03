// Крок 4. Заповнення бази: 20 користувачів, 10 категорій, 60 постів, понад 250 коментарів (з відповідями),
// реакції, перегляди (патерн Bucket), геолокація частини постів, сповіщення авторам.
// Дані генеруються детерміновано — при кожному запуску однакові.
load("/lab07/lib/common.js");
load("/lab07/lib/data.js");

title("Крок 4. Заповнення бази тестовими даними");

const rnd = makeRandom(7);
const pick = arr => arr[Math.floor(rnd() * arr.length)];
const randInt = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const DAY = 86400000;
const sha256 = s => require("crypto").createHash("sha256").update(s).digest("hex");

// ---------------------------------------------------------------- users
const users = USERS.map(([username, full_name, role, bio, spec], i) => {
  const u = { _id: new ObjectId(), username, email: username.replace(/_/g, ".") + "@sportclub.lutsk.ua", full_name, role,
              password_hash: sha256("password-" + username), created_at: new Date(Date.UTC(2026, 0, 10) + i * 5 * DAY) };
  if (bio) u.bio = bio;
  if (spec) u.specialization = spec;
  return u;
});
db.users.insertMany(users);
const byName = Object.fromEntries(users.map(u => [u.username, u]));
const readers = users.filter(u => u.role === "reader");
const commenters = users.filter(u => u.role !== "admin");

// ---------------------------------------------------------------- categories
db.categories.insertMany(CATEGORIES.map(([slug, name, description, color, tags]) => ({ _id: slug, name, description, color, tags })));

// ---------------------------------------------------------------- posts
function makeComment(parent, user, created, status) {
  const _id = new ObjectId();
  return {
    _id, parent_id: parent ? parent._id : null,
    path: parent ? parent.path + "/" + _id.toString() : _id.toString(),
    depth: NumberInt(parent ? parent.depth + 1 : 0),
    author: { user_id: user._id, username: user.username },
    text: status === "rejected" ? pick(SPAM) : (parent ? pick(REPLIES) : pick(COMMENTS)),
    status, created_at: created
  };
}

const posts = [];
const notifications = [];
const viewBuckets = [];
let postNo = 0;
CATEGORIES.forEach(([slug, catName, , , catTags, authors, titles]) => {
  titles.forEach((t, k) => {
    postNo++;
    const author = byName[authors[k % authors.length]];
    const created = new Date(Date.UTC(2026, 5, 1) + Math.floor(rnd() * 180) * DAY + randInt(8, 20) * 3600000);
    const status = postNo % 15 === 0 ? "draft" : (postNo % 29 === 0 ? "archived" : "published");
    const sentences = SENTENCES.slice().sort(() => rnd() - 0.5);
    const paragraphs = [0, 1, 2].map(p => sentences.slice(p * 4, p * 4 + 4).join(" "));
    paragraphs[0] = INTRO[slug][k % 3] + " " + paragraphs[0];        // тема статті — у першому реченні
    const content = paragraphs.join("\n\n");
    const tags = catTags.slice().sort(() => rnd() - 0.5).slice(0, randInt(2, 4));

    // коментарі: верхній рівень + відповіді до 2 рівнів вкладеності
    const comments = [];
    if (status === "published") {
      const top = randInt(2, 6);
      for (let c = 0; c < top; c++) {
        const r = rnd();
        const st = r < 0.08 ? "rejected" : (r < 0.22 ? "pending" : "approved");
        const cm = makeComment(null, pick(commenters), new Date(created.getTime() + randInt(1, 72) * 3600000), st);
        if (st !== "pending") cm.moderated_by = "admin_club";
        if (st === "pending" && rnd() < 0.3) cm.text = pick(SPAM);     // частина спаму ще чекає модерації
        comments.push(cm);
        if (st === "approved" && rnd() < 0.6) {                     // відповідь автора посту або читача
          let replyUser = rnd() < 0.6 ? author : pick(readers);
          if (replyUser._id.equals(cm.author.user_id)) replyUser = readers.find(u => !u._id.equals(cm.author.user_id));
          const r1 = makeComment(cm, replyUser, new Date(cm.created_at.getTime() + randInt(1, 24) * 3600000), "approved");
          r1.moderated_by = "admin_club";
          comments.push(r1);
          if (rnd() < 0.4) {                                          // відповідь на відповідь
            const r2 = makeComment(r1, cm.author.user_id.equals(replyUser._id) ? readers.find(u => !u._id.equals(replyUser._id)) : byName[cm.author.username],
                                   new Date(r1.created_at.getTime() + randInt(1, 12) * 3600000), "approved");
            r2.moderated_by = "admin_club";
            if (r2.author.user_id.equals(cm.author.user_id)) r2.text = pick(THANKS);   // автор питання дякує
            comments.push(r2);
          }
        }
      }
    }
    const approved = comments.filter(c => c.status === "approved").length;

    // реакції: унікальні користувачі
    const shuffled = commenters.slice().sort(() => rnd() - 0.5);
    const nLikes = status === "published" ? randInt(0, 12) : 0;
    const nDislikes = status === "published" ? randInt(0, 3) : 0;
    const likes = shuffled.slice(0, nLikes).map(u => u._id);
    const dislikes = shuffled.slice(nLikes, nLikes + nDislikes).map(u => u._id);

    const post = {
      _id: new ObjectId(), title: t, slug: translit(t),
      excerpt: paragraphs[0].slice(0, 180).replace(/\s\S*$/, "") + "…",
      content,
      author: { user_id: author._id, username: author.username, full_name: author.full_name },
      category: { _id: slug, name: catName },
      tags, status,
      statistics: { views: NumberInt(0), likes: NumberInt(likes.length), dislikes: NumberInt(dislikes.length), comments_count: NumberInt(approved) },
      reactions: { likes, dislikes },
      comments,
      version: NumberInt(1),
      created_at: created,
      published_at: status === "draft" ? null : new Date(created.getTime() + 3600000),
      updated_at: created
    };
    if (rnd() < 0.6) {                                                  // місце події / тренування
      const [place, lng, lat] = pick(PLACES);
      post.location = { type: "Point", coordinates: [lng + (rnd() - 0.5) * 0.002, lat + (rnd() - 0.5) * 0.002], place };
    }

    // перегляди: патерн Bucket — один документ на пост і місяць з лічильниками по днях
    if (status !== "draft") {
      let total = 0;
      for (let m = created.getUTCMonth(); m <= 10; m++) {
        const days = {}; let sum = 0;
        for (let dd = 1; dd <= 28; dd += randInt(1, 4)) { const v = randInt(1, 25); days[String(dd).padStart(2, "0")] = NumberInt(v); sum += v; }
        viewBuckets.push({ post_id: post._id, month: "2026-" + String(m + 1).padStart(2, "0"), days, total: NumberInt(sum) });
        total += sum;
      }
      post.statistics.views = NumberInt(total);
    }

    // сповіщення автору про коментарі читачів
    comments.filter(c => !c.author.user_id.equals(author._id) && c.status !== "rejected").forEach(c => notifications.push({
      user_id: author._id, type: c.parent_id ? "reply" : "comment", post_id: post._id, comment_id: c._id,
      message: c.author.username + (c.parent_id ? " відповів у коментарях до «" : " прокоментував «") + t + "»",
      read: c.created_at < new Date(Date.UTC(2026, 10, 1)), created_at: c.created_at
    }));
    posts.push(post);
  });
});
db.posts.insertMany(posts);
db.post_views.insertMany(viewBuckets);
notifications.forEach(n => { if (n.read) n.read_at = new Date(); });
db.notifications.insertMany(notifications);

step("Кількість документів");
const all = db.posts.aggregate([{ $project: { n: { $size: "$comments" },
  replies: { $size: { $filter: { input: "$comments", cond: { $gt: ["$$this.depth", 0] } } } } } },
  { $group: { _id: null, comments: { $sum: "$n" }, replies: { $sum: "$replies" } } }]).next();
tbl([
  { what: "користувачі (users)", count: db.users.countDocuments(),
    details: ["author", "reader", "admin"].map(r => r + ": " + db.users.countDocuments({ role: r })).join(", ") },
  { what: "категорії (categories)", count: db.categories.countDocuments(), details: "тегів у довіднику: " +
    db.categories.aggregate([{ $unwind: "$tags" }, { $group: { _id: "$tags" } }, { $count: "n" }]).next().n },
  { what: "пости (posts)", count: db.posts.countDocuments(),
    details: ["published", "draft", "archived"].map(s => s + ": " + db.posts.countDocuments({ status: s })).join(", ") },
  { what: "коментарі (вбудовані)", count: all.comments, details: "з них відповідей: " + all.replies },
  { what: "post_views (bucket)", count: db.post_views.countDocuments(), details: "документ = пост × місяць" },
  { what: "notifications", count: db.notifications.countDocuments(), details: "непрочитаних: " + db.notifications.countDocuments({ read: false }) },
  { what: "пости з геолокацією", count: db.posts.countDocuments({ location: { $exists: true } }), details: "" }
]);

step("Приклад документа посту (коментарі скорочено до двох)");
printjson(db.posts.findOne({ status: "published", "comments.1": { $exists: true } },
                           { content: 0, reactions: 0, comments: { $slice: 2 } }));
