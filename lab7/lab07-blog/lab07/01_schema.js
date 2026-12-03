// Крок 1–2. Схема документів блогу спортклубу і колекції з валідацією $jsonSchema
// Запуск: docker compose exec mongo mongosh sportblog --quiet --file /lab07/01_schema.js
load("/lab07/lib/common.js");

title("Крок 1–2. Колекції блогу з валідацією схеми");

db.dropDatabase();

// ---------------------------------------------------------------- users
// Ролі: author — тренер, що пише статті; reader — учасник клубу; admin — модератор.
db.createCollection("users", { validator: { $jsonSchema: {
  bsonType: "object",
  required: ["username", "email", "full_name", "role", "password_hash", "created_at"],
  properties: {
    username:      { bsonType: "string", pattern: "^[a-z0-9_]{3,30}$", description: "латиниця, цифри, _" },
    email:         { bsonType: "string", pattern: "^[^@\\s]+@[^@\\s]+\\.[a-z]{2,}$" },
    full_name:     { bsonType: "string", minLength: 3, maxLength: 80 },
    role:          { enum: ["author", "reader", "admin"] },
    password_hash: { bsonType: "string", minLength: 64, maxLength: 64, description: "SHA-256 у hex" },
    bio:           { bsonType: "string", maxLength: 500 },
    specialization:{ bsonType: "string" },
    created_at:    { bsonType: "date" }
  }
} } });

// ---------------------------------------------------------------- categories
// Категорії разом з рекомендованими тегами (вкладений масив).
db.createCollection("categories", { validator: { $jsonSchema: {
  bsonType: "object",
  required: ["_id", "name", "description", "tags"],
  properties: {
    _id:         { bsonType: "string", pattern: "^[a-z0-9-]+$", description: "slug категорії" },
    name:        { bsonType: "string", minLength: 2, maxLength: 50 },
    description: { bsonType: "string", maxLength: 300 },
    color:       { bsonType: "string", pattern: "^#[0-9a-f]{6}$" },
    tags:        { bsonType: "array", uniqueItems: true, items: { bsonType: "string", pattern: "^[a-zа-щьюяєіїґ0-9-]+$" } }
  }
} } });

// ---------------------------------------------------------------- posts
// Пост: автор і категорія вкладені частково (денормалізація для швидкого показу),
// коментарі вбудовані з посиланням на батьківський коментар (дерево), статистика — вкладений документ.
const commentSchema = {
  bsonType: "object",
  required: ["_id", "author", "text", "status", "created_at", "path", "depth"],
  properties: {
    _id:        { bsonType: "objectId" },
    parent_id:  { bsonType: ["objectId", "null"] },
    path:       { bsonType: "string", description: "матеріалізований шлях: id предків через /" },
    depth:      { bsonType: "int", minimum: 0, maximum: 5 },
    author:     { bsonType: "object", required: ["user_id", "username"],
                  properties: { user_id: { bsonType: "objectId" }, username: { bsonType: "string" } } },
    text:       { bsonType: "string", minLength: 2, maxLength: 2000 },
    status:     { enum: ["pending", "approved", "rejected"] },
    created_at: { bsonType: "date" },
    moderated_by: { bsonType: "string" }
  }
};
db.createCollection("posts", { validator: { $jsonSchema: {
  bsonType: "object",
  required: ["title", "slug", "content", "author", "category", "tags", "status", "statistics", "comments", "created_at", "version"],
  properties: {
    title:    { bsonType: "string", minLength: 5, maxLength: 200 },
    slug:     { bsonType: "string", pattern: "^[a-z0-9-]+$" },
    excerpt:  { bsonType: "string", maxLength: 400 },
    content:  { bsonType: "string", minLength: 50 },
    author:   { bsonType: "object", required: ["user_id", "username", "full_name"],
                properties: { user_id: { bsonType: "objectId" }, username: { bsonType: "string" }, full_name: { bsonType: "string" } } },
    category: { bsonType: "object", required: ["_id", "name"],
                properties: { _id: { bsonType: "string" }, name: { bsonType: "string" } } },
    tags:     { bsonType: "array", maxItems: 10, uniqueItems: true, items: { bsonType: "string" } },
    status:   { enum: ["draft", "published", "archived"] },
    statistics: { bsonType: "object", required: ["views", "likes", "dislikes", "comments_count"],
                  properties: { views: { bsonType: ["int", "long"], minimum: 0 }, likes: { bsonType: "int", minimum: 0 },
                                dislikes: { bsonType: "int", minimum: 0 }, comments_count: { bsonType: "int", minimum: 0 } } },
    reactions: { bsonType: "object", properties: {
                  likes: { bsonType: "array", items: { bsonType: "objectId" } },
                  dislikes: { bsonType: "array", items: { bsonType: "objectId" } } } },
    comments: { bsonType: "array", items: commentSchema },
    location: { bsonType: "object", required: ["type", "coordinates"],
                properties: { type: { enum: ["Point"] },
                              coordinates: { bsonType: "array", minItems: 2, maxItems: 2, items: { bsonType: "double" } },
                              place: { bsonType: "string" } } },
    version:      { bsonType: "int", minimum: 1 },
    created_at:   { bsonType: "date" },
    published_at: { bsonType: ["date", "null"] },
    updated_at:   { bsonType: "date" }
  }
} } });

// ---------------------------------------------------------------- допоміжні колекції (рівні 2–3)
db.createCollection("post_versions");   // історія редагувань постів
db.createCollection("notifications", { validator: { $jsonSchema: {
  bsonType: "object",
  required: ["user_id", "type", "post_id", "message", "read", "created_at"],
  properties: { type: { enum: ["comment", "reply", "moderation"] }, read: { bsonType: "bool" } }
} } });
db.createCollection("post_views");      // патерн Bucket: перегляди посту за місяць в одному документі

step("Колекції та правила валідації");
tbl(db.getCollectionInfos().map(c => ({
  collection: c.name,
  validator: c.options.validator ? "так" : "—",
  "обов'язкові поля": c.options.validator ? (c.options.validator.$jsonSchema.required || []).join(", ") : ""
})).sort((a, b) => a.collection.localeCompare(b.collection)));
