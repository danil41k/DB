// Крок 3. Індекси: унікальні, для пошуку постів за автором, категорією і датою, теги, текст, геолокація
load("/lab07/lib/common.js");

title("Крок 3. Індекси");

// Унікальність
db.users.createIndex({ username: 1 }, { unique: true, name: "uq_username" });
db.users.createIndex({ email: 1 }, { unique: true, name: "uq_email" });
db.posts.createIndex({ slug: 1 }, { unique: true, name: "uq_slug" });

// Пошук постів: автор / категорія + сортування за датою публікації (правило ESR: рівність → сортування)
db.posts.createIndex({ "author.user_id": 1, published_at: -1 }, { name: "ix_author_date" });
db.posts.createIndex({ "category._id": 1, published_at: -1 }, { name: "ix_category_date" });
db.posts.createIndex({ status: 1, published_at: -1 }, { name: "ix_status_date" });   // стрічка опублікованих

// Теги (multikey) і популярність
db.posts.createIndex({ tags: 1, published_at: -1 }, { name: "ix_tags_date" });
db.posts.createIndex({ "statistics.views": -1 }, { name: "ix_views" });

// Повнотекстовий пошук: назва важливіша за зміст
db.posts.createIndex({ title: "text", content: "text", tags: "text" },
                     { name: "txt_posts", weights: { title: 10, tags: 5, content: 1 }, default_language: "none" });

// Геолокація
db.posts.createIndex({ location: "2dsphere" }, { name: "geo_location" });

// Модерація: коментарі зі статусом pending
db.posts.createIndex({ "comments.status": 1 }, { name: "ix_comment_status" });

// Допоміжні колекції
db.post_versions.createIndex({ post_id: 1, version: -1 }, { unique: true, name: "uq_post_version" });
db.notifications.createIndex({ user_id: 1, read: 1, created_at: -1 }, { name: "ix_user_unread" });
db.notifications.createIndex({ read_at: 1 }, { expireAfterSeconds: 30 * 24 * 3600, name: "ttl_read_30d" }); // прочитані живуть 30 днів
db.post_views.createIndex({ post_id: 1, month: 1 }, { unique: true, name: "uq_post_month" });

step("Створені індекси");
const rows = [];
["users", "posts", "post_versions", "notifications", "post_views"].forEach(c =>
  db[c].getIndexes().filter(i => i.name !== "_id_").forEach(i => rows.push({
    collection: c, name: i.name,
    key: JSON.stringify(i.key).replace(/"_fts":"text","_ftsx":1/, '"text":"title,content,tags"'),
    options: [i.unique ? "unique" : "", i.expireAfterSeconds ? "TTL " + i.expireAfterSeconds / 86400 + " д" : "",
              i.weights ? "weights " + JSON.stringify(i.weights) : ""].filter(Boolean).join(", ")
  })));
tbl(rows);
