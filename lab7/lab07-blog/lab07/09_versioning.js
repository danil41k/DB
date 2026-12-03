// Рівень 3. Версіонування постів зі збереженням історії редагувань
load("/lab07/lib/common.js");
load("/lab07/lib/post_versions.js");

title("Рівень 3. Версіонування постів");

const post = db.posts.findOne({ title: "Як скласти програму тренувань на перший місяць" });
db.post_versions.deleteMany({ post_id: post._id });                  // скрипт можна запускати повторно
db.posts.updateOne({ _id: post._id }, { $set: { version: NumberInt(1) } });

step("1. Три редагування посту різними людьми");
print("→ версія " + editPost(post._id, { title: "Програма тренувань на перший місяць: покроково" }, "s_boyko", "уточнено назву"));
print("→ версія " + editPost(post._id, { tags: post.tags.concat(["розминка"]).slice(0, 5) }, "s_boyko", "додано тег"));
print("→ версія " + editPost(post._id, { content: post.content + "\n\nОновлено: додайте одне заняття з кардіо на тиждень." },
                             "admin_club", "доповнено висновок"));
print("Редагування без змін не створює версію: → версія " + editPost(post._id, { title: "Програма тренувань на перший місяць: покроково" }, "s_boyko"));

step("2. Історія редагувань");
tbl(history(post._id));

step("3. Документ версії в post_versions (знімок полів ДО редагування)");
printjson(db.post_versions.findOne({ post_id: post._id, version: 3 }, { _id: 0, "snapshot.content": 0 }));

step("4. Відновлення першої версії (відкат теж стає новою версією, історія не губиться)");
print("→ версія " + restoreVersion(post._id, 1, "admin_club"));
tbl(db.posts.find({ _id: post._id }, { title: 1, tags: 1, version: 1 }), ["title", "tags", "version"]);
tbl(history(post._id).slice(-2));

step("5. Атомарність: помилка всередині транзакції скасовує запис історії");
const before = db.post_versions.countDocuments({ post_id: post._id });
try {
  editPost(post._id, { title: "Ні" }, "s_boyko", "надто коротка назва");       // порушує $jsonSchema (minLength 5)
} catch (e) { print("Помилка: " + e.message.split(":")[0]); }
print("Версій до: " + before + ", після: " + db.post_versions.countDocuments({ post_id: post._id }) +
      "; назва в пості: «" + db.posts.findOne({ _id: post._id }).title + "»");
