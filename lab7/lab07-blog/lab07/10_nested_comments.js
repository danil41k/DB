// Рівень 3. Вкладені коментарі з рекурсивною структурою
// Модель: коментарі вбудовані в пост одним плоским масивом; кожен має parent_id і матеріалізований шлях path
// ("id_кореня/id_відповіді/..."). Сортування за path дає порядок «гілка за гілкою», а дерево будується рекурсивно.
load("/lab07/lib/common.js");

title("Рівень 3. Вкладені коментарі");

const post = db.posts.aggregate([
  { $match: { status: "published" } },
  { $set: { deep: { $size: { $filter: { input: "$comments", cond: { $eq: ["$$this.depth", 2] } } } } } },
  { $sort: { deep: -1, "statistics.comments_count": -1 } }, { $limit: 1 }]).next();

// Рекурсивна побудова дерева з плоского масиву
function buildTree(comments, parentId) {
  return comments
    .filter(c => String(c.parent_id) === String(parentId))
    .sort((a, b) => a.created_at - b.created_at)
    .map(c => ({ c, replies: buildTree(comments, c._id) }));
}
function printTree(nodes, level) {
  nodes.forEach(n => {
    print("  ".repeat(level + 1) + (level ? "↳ " : "• ") + n.c.author.username + " [" + n.c.status + "]: " + n.c.text);
    printTree(n.replies, level + 1);
  });
}

step("1. Дерево коментарів посту «" + post.title + "» (рекурсивний обхід)");
printTree(buildTree(post.comments, null), 0);

step("2. Додати відповідь на відповідь: батько визначає path і depth нового коментаря");
function reply(postId, parentId, user, text) {
  const p = db.posts.findOne({ _id: postId, "comments._id": parentId }, { "comments.$": 1 });
  const parent = p.comments[0];
  const _id = new ObjectId();
  const c = { _id, parent_id: parentId, path: parent.path + "/" + _id, depth: NumberInt(parent.depth + 1),
              author: { user_id: user._id, username: user.username }, text, status: "pending", created_at: new Date() };
  db.posts.updateOne({ _id: postId }, { $push: { comments: c } });
  return c;
}
const deepest = post.comments.filter(c => c.depth === 2)[0];
const user = db.users.findOne({ username: "maksym_levytskyi" });
const added = reply(post._id, deepest._id, user, "А як це поєднати з тренуваннями в залі?");
print("Додано: depth = " + added.depth + ", path = " + added.path.split("/").map(x => x.slice(-4)).join("/"));

step("3. Уся гілка одного кореневого коментаря одним запитом: path починається з id кореня");
const rootId = deepest.path.split("/")[0];
tbl(db.posts.aggregate([
  { $match: { _id: post._id } },
  { $project: { branch: { $filter: { input: "$comments", cond: { $eq: [{ $indexOfCP: ["$$this.path", rootId] }, 0] } } } } },
  { $unwind: "$branch" }, { $sort: { "branch.path": 1 } },
  { $project: { _id: 0, depth: "$branch.depth", user: "$branch.author.username", text: "$branch.text", status: "$branch.status" } }
]), ["depth", "user", "status", "text"]);

step("4. Рекурсивний підрахунок відповідей ($graphLookup по коментарях посту)");
db.posts.aggregate([                     // тимчасова колекція: $graphLookup працює між документами колекції
  { $match: { _id: post._id } },
  { $unwind: "$comments" }, { $replaceWith: "$comments" },
  { $out: "tmp_comments" }]);
tbl(db.tmp_comments.aggregate([
  { $match: { parent_id: null } },
  { $graphLookup: { from: "tmp_comments", startWith: "$_id", connectFromField: "_id", connectToField: "parent_id",
                    as: "thread", depthField: "level" } },
  { $project: { _id: 0, user: "$author.username", text: 1, replies_total: { $size: "$thread" },
                max_depth: { $add: [{ $max: "$thread.level" }, 1] } } },
  { $sort: { replies_total: -1 } }
]), ["user", "text", "replies_total", "max_depth"]);
db.tmp_comments.drop();

step("5. Глибина вкладеності по всьому блогу");
tbl(db.posts.aggregate([{ $unwind: "$comments" }, { $group: { _id: "$comments.depth", comments: { $sum: 1 } } }, { $sort: { _id: 1 } },
                        { $project: { _id: 0, depth: "$_id", comments: 1 } }]));
