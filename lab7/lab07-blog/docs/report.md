# Звіт з лабораторної роботи №7

## Повний цикл розробки NoSQL застосунку з інтеграцією

**ПІБ студента:** Остаповець Данило Олександрович

**Предметна область:** Блог спортивного клубу «Енергія» (продовження теми «Система управління спортивним клубом»)

**Рівень виконання:** Рівень 3

---

# Мета роботи

Пройти повний цикл розробки застосунку на документній базі даних: спроєктувати схему документів для блог-системи, забезпечити цілісність даних валідацією та індексами, наповнити базу реалістичними даними, реалізувати агрегаційну аналітику, вебінтерфейс і REST API, а також порівняти документну модель з еквівалентною реляційною схемою на тестах продуктивності.

---

# 1. Середовище та запуск

| Компонент | Технологія | Контейнер / порт |
|---|---|---|
| СКБД | MongoDB 8.0 (набір реплік `rs0` з одного вузла — для транзакцій і Change Streams) | `sportblog_mongo`, 27017 |
| Наповнення | одноразовий контейнер, що виконує скрипти 01–03, якщо база порожня | `sportblog_seed` |
| Вебзастосунок і REST API | Python 3.12, Flask 3.1, pymongo, matplotlib (графіки) | `sportblog_web`, **8080** |
| Реляційна база для порівняння | PostgreSQL 17 (схема `compare/schema.sql`) | `sportblog_pg`, 5434 |

Усі образи мають збірки для amd64 і arm64, тому лабораторна однаково запускається на Windows, Linux і macOS (Intel та Apple Silicon). На комп'ютері потрібен лише Docker Desktop — MongoDB, Python, Node.js чи PostgreSQL встановлювати не треба. Вебзастосунок відкривається на порту **8080**, бо на macOS порт 5000 зайнятий службою AirPlay Receiver.

```bash
docker compose up -d                 # перший запуск 1–2 хв: збирається образ web, seed наповнює базу
docker compose ps                    # sportblog_seed: Exited (0), решта — Up / healthy
# http://localhost:8080
docker compose exec mongo mongosh sportblog          # консоль MongoDB
docker compose exec mongo mongosh sportblog --quiet --file /lab07/04_aggregations.js   # окремий крок
```

Набір реплік ініціалізує healthcheck контейнера `mongo` — вебзастосунок і seed стартують лише після того, як вузол став PRIMARY:

```javascript
// Healthcheck контейнера mongo: ініціалізує набір реплік rs0 з одного вузла (потрібен для транзакцій)
// і повертає успіх лише тоді, коли вузол став PRIMARY.
try {
  rs.status();
} catch (e) {
  if (e.codeName !== "NotYetInitialized") throw e;
  rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "mongo:27017" }] });
}
if (!db.hello().isWritablePrimary) quit(1);
```

```yaml
# Лабораторна робота №7 — блог спортивного клубу на MongoDB + Flask.
#   mongo    — MongoDB 8.0 (набір реплік rs0 з одного вузла — потрібен для транзакцій)
#   seed     — одноразово створює колекції, індекси і тестові дані (якщо база порожня)
#   web      — вебзастосунок Flask + REST API, http://localhost:8080
#   postgres — реляційна схема блогу для порівняльного аналізу
# Усі образи мають збірки для amd64 і arm64 (Windows, Linux, macOS Intel / Apple Silicon).
# Запуск:  docker compose up -d

services:
  mongo:
    image: mongo:8.0
    container_name: sportblog_mongo
    hostname: mongo
    command: ["mongod", "--replSet", "rs0", "--bind_ip_all"]
    ports:
      - "27017:27017"
    volumes:
      - mongo_data:/data/db
      - ./lab07:/lab07:ro,z
    healthcheck:                         # заодно один раз ініціалізує набір реплік
      test: ["CMD", "mongosh", "--quiet", "--file", "/lab07/lib/init_replica.js"]
      interval: 5s
      timeout: 20s
      retries: 30
      start_period: 5s
    restart: unless-stopped

  seed:
    image: mongo:8.0
    container_name: sportblog_seed
    depends_on:
      mongo:
        condition: service_healthy
    volumes:
      - ./lab07:/lab07:ro,z
    command: ["bash", "/lab07/seed.sh"]
    restart: "no"

  web:
    build: ./web_app
    container_name: sportblog_web
    depends_on:
      mongo:
        condition: service_healthy
      postgres:
        condition: service_healthy
    environment:
      MONGO_URL: mongodb://mongo:27017/?replicaSet=rs0
      MONGO_DB: sportblog
      PG_DSN: host=postgres dbname=sportblog user=postgres password=password
    ports:
      - "8080:5000"                      # на macOS порт 5000 зайнятий AirPlay, тому зовні 8080
    volumes:
      - ./compare:/compare:ro,z
      - ./tools:/tools:ro,z
    restart: unless-stopped

  postgres:
    image: postgres:17-alpine
    container_name: sportblog_pg
    environment:
      POSTGRES_DB: sportblog
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: password       # навчальний пароль
    ports:
      - "5434:5432"
    volumes:
      - pg_data:/var/lib/postgresql/data
      - ./compare/schema.sql:/docker-entrypoint-initdb.d/01_schema.sql:ro,z
    healthcheck:
      test: ["CMD", "pg_isready", "-U", "postgres", "-d", "sportblog"]
      interval: 5s
      timeout: 5s
      retries: 20
    restart: unless-stopped

volumes:
  mongo_data:
  pg_data:
```

![alt text](image-1.png)
![alt text](image-2.png)

![alt text](image.png)

---

# 2. Рівень 1

## 2.1 Проєктування схеми документів

Схема спроєктована від запитів, які виконує блог найчастіше: «показати стрічку», «відкрити пост з коментарями», «пости категорії / автора / тегу». Тому все, що читається разом з постом, зберігається **всередині** документа посту, а те, що живе окремим життям, — в окремих колекціях.

| Колекція | Що зберігає | Вбудовано | Посилання |
|---|---|---|---|
| `users` | 20 користувачів з ролями `author` (тренери), `reader` (учасники клубу), `admin` | — | — |
| `categories` | 10 категорій, `_id` = slug, колір і рекомендовані теги (масив) | `tags[]` | — |
| `posts` | статті | коментарі (`comments[]`), статистика (`statistics`), реакції (`reactions`), теги, геолокація, копія імені автора і назви категорії | `author.user_id`, `category._id` |
| `post_versions` | знімки попередніх версій посту | `snapshot` | `post_id` |
| `notifications` | сповіщення авторам | — | `user_id`, `post_id`, `comment_id` |
| `post_views` | перегляди за місяць (патерн Bucket) | `days{01..31}` | `post_id` |

Рішення щодо вбудовування і посилань:

- **Коментарі вбудовані** в пост — вони завжди показуються разом з ним і не мають сенсу окремо (зв'язок «один до кількох», кількість обмежена). Відповіді на коментарі зберігаються в тому самому масиві з `parent_id` і матеріалізованим шляхом `path` (див. 4.2).
- **Автор і категорія** — частково денормалізовані: у пості зберігається `user_id` + `username` + `full_name`, щоб стрічку можна було показати без `$lookup`. Платою за це є оновлення копій при зміні імені (виміряно в 4.8, операція W2).
- **Перегляди** зберігаються двічі: загальний лічильник `statistics.views` у пості (швидке сортування за популярністю) і помісячні «відра» в `post_views`, щоб документ посту не ріс від щоденної статистики.
- **Версії і сповіщення** — окремі колекції: їх кількість необмежена, і вони потрібні рідко.

## 2.2 Колекції з валідацією схеми

Валідатори `$jsonSchema` контролюють обов'язкові поля, типи BSON, шаблони (username латиницею, email, slug, колір `#rrggbb`), переліки (`role`, `status` посту і коментаря), межі (довжина назви, розмір масиву тегів, глибина вкладеності коментаря ≤ 5), структуру вкладених документів (автор, статистика, кожен коментар, GeoJSON-точка).

```javascript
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
```

![alt text](image-3.png)

## 2.3 Індекси

| Індекс | Для якого запиту |
|---|---|
| `uq_username`, `uq_email`, `uq_slug` | унікальність користувачів і адрес постів |
| `ix_author_date`, `ix_category_date` | пости автора / категорії, найновіші першими (рівність → сортування) |
| `ix_status_date` | стрічка опублікованих постів і пагінація |
| `ix_tags_date` (multikey) | пошук за одним чи кількома тегами |
| `ix_views` | «найпопулярніші» |
| `txt_posts` | повнотекстовий пошук, вага назви 10, тегів 5, змісту 1 |
| `geo_location` (2dsphere) | пошук постів за координатами |
| `ix_comment_status` | черга модерації |
| `uq_post_version`, `ix_user_unread`, `uq_post_month` | версії, непрочитані сповіщення, bucket переглядів |
| `ttl_read_30d` | прочитані сповіщення автоматично видаляються через 30 днів |

```javascript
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
```

![alt text](image-4.png)

## 2.4 Наповнення реалістичними даними

Скрипт `03_seed.js` генерує дані детерміновано (однаково при кожному запуску) з довідників `lib/data.js`: тренери клубу пишуть статті своєї спеціалізації, учасники клубу коментують, автори відповідають, адміністратор модерує. Частина коментарів — спам, який чекає модерації або вже відхилений.

| Що | Вимога | Отримано |
|---|---|---|
| Користувачі | 20 | 20 (8 авторів, 11 читачів, 1 адміністратор) |
| Категорії | 10 | 10 (+ 47 рекомендованих тегів) |
| Пости | ≥ 50 | 60 (54 опубліковані, 4 чернетки, 2 в архіві) |
| Коментарі | ≥ 200 | 345, з них 143 відповіді (до 2 рівнів вкладеності) |
| Додатково | — | 25 постів з геолокацією, 178 bucket-документів переглядів, 265 сповіщень |

```javascript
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
```

Фрагмент довідника (повністю — `lab07/lib/data.js`):

```javascript
// Довідникові дані блогу спортклубу: користувачі, категорії, назви статей, фрази для тексту і коментарів.

var USERS = [
  ["admin_club", "Данило Остаповець", "admin", "Адміністратор блогу та модератор коментарів.", ""],
  ["s_boyko", "Сергій Бойко", "author", "Тренер з фітнесу і функціонального тренінгу, 8 років стажу.", "Фітнес"],
  ["r_demchuk", "Руслан Демчук", "author", "Майстер спорту з боксу, тренує дорослих і підлітків.", "Бокс"],
  ["o_lisova", "Олена Лісова", "author", "Інструкторка хатха-йоги, веде заняття для здоров'я спини.", "Йога"],
  ["m_kozak", "Марина Козак", "author", "Пілатес і стретчинг, відновлення після травм.", "Пілатес"],
  ["a_kovchuk", "Антон Ковчук", "author", "Тренер кросфіту, CrossFit Level 2.", "Кросфіт"],
  ["n_onyshchuk", "Наталія Онищук", "author", "Тренерка з плавання та аквааеробіки.", "Плавання"],
  ["i_shpak", "Ігор Шпак", "author", "Майстер спорту з пауерліфтингу, суддя національної категорії.", "Пауерліфтинг"],
  ["k_moroz", "Катерина Мороз", "author", "Нутриціологиня клубу, складає програми харчування.", "Харчування"],
  ["ivan_petrenko", "Іван Петренко", "reader", "", ""],
  ["oleg_savchuk", "Олег Савчук", "reader", "", ""],
  ["maria_koval", "Марія Коваль", "reader", "", ""],
  ["yulia_hnatiuk", "Юлія Гнатюк", "reader", "", ""],
  ["andrii_melnyk", "Андрій Мельник", "reader", "", ""],
  ["maksym_levytskyi", "Максим Левицький", "reader", "", ""],
  ["oksana_romaniuk", "Оксана Романюк", "reader", "", ""],
  ["taras_shevchuk", "Тарас Шевчук", "reader", "", ""],
  ["nazar_klymchuk", "Назар Климчук", "reader", "", ""],
  ["iryna_sydoruk", "Ірина Сидорук", "reader", "", ""],
  ["sofia_tkachuk", "Софія Ткачук", "reader", "", ""]
];

// [slug, назва, опис, колір, теги, автори (username), назви статей]
var CATEGORIES = [
  ["trenuvannia", "Тренування", "Програми тренувань, техніка вправ і поради для початківців.", "#2e7d32",
   ["техніка", "початківцям", "програма", "сила", "витривалість"], ["s_boyko", "i_shpak"],
   ["Як скласти програму тренувань на перший місяць", "П'ять помилок новачків у тренажерному залі",
```

![alt text](image-5.png)
![alt text](image-6.png)
![alt text](image-7.png)

## 2.5 Агрегаційні запити

- **Топ-10 авторів** — `$match` опублікованих → `$group` за `author.user_id` → `$sort` → `$limit`. Лідер — нутриціологиня Катерина Мороз (9 постів).
- **Популярні категорії** — кількість постів, сумарні перегляди і середня кількість коментарів за категорією.
- **Статистика коментарів** — `$facet` за один прохід рахує загальну кількість (345 на 54 пости, у середньому 6,39), розподіл за статусами (295 схвалено, 32 очікує, 18 відхилено) і пост з найбільшою кількістю коментарів.
- Додатково — найактивніші коментатори і публікації по місяцях.

```javascript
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
```

![alt text](image-8.png)
![alt text](image-9.png)

## 2.6 HTML-інтерфейс

Сторінки рендерить Flask (шаблони Jinja), а список постів довантажує JavaScript (`static/app.js`) з REST API: пошук, фільтр категорії, сортування, теги і пагінація працюють без перезавантаження сторінки, а параметри зберігаються в адресі, тож посиланням можна поділитися. Сторінка посту показує текст, теги, місце, лічильники, кнопки реакцій і дерево коментарів.

Користувача обирають у списку в шапці (навчальний режим без паролів): від ролі залежить, які дії доступні — читач коментує і ставить лайки, автор ще й пише та редагує пости, адміністратор модерує коментарі.

```python
"""Блог спортивного клубу: сторінки (Flask + Jinja) і REST API (api.py). Дані — MongoDB (blog.py)."""
from flask import Flask, Response, abort, flash, g, redirect, render_template, request, url_for

import blog
import charts
from api import api

app = Flask(__name__)
app.secret_key = "sportblog_secret_key"   # навчальний ключ для flash-повідомлень
app.register_blueprint(api)
app.json.ensure_ascii = False             # кирилиця в JSON без \uXXXX


@app.template_filter("date")
def date_filter(value, fmt="%d.%m.%Y"):
    return value.strftime(fmt) if value else ""


@app.before_request
def load_user():
    g.users = blog.users()
    g.user = next((u for u in g.users if u["username"] == request.cookies.get("user")), None)
    g.unread = blog.unread_count(g.user["_id"]) if g.user else 0


def require_user(role=None):
    if not g.user:
        flash("Спочатку оберіть користувача у правому верхньому куті")
        abort(redirect(url_for("index")))
    if role and g.user["role"] not in role:
        flash("Ця дія доступна лише ролям: " + ", ".join(role))
        abort(redirect(url_for("index")))


@app.route("/login-as", methods=["GET", "POST"])
def login_as():
    """Перемикання користувача (навчальний режим без паролів): форма у шапці або посилання ?username=&next="""
    values = request.form if request.method == "POST" else request.args
    response = redirect(values.get("next") or url_for("index"))
    response.set_cookie("user", values.get("username", ""), max_age=30 * 24 * 3600)
    return response


@app.route("/")
def index():
    return render_template("index.html", categories=blog.categories(), tags=blog.all_tags())


@app.route("/post/<slug>")
def post(slug):
    p = blog.get_post(slug)
    if not p or (p["status"] != "published" and not g.user):
        abort(404)
    show_all = bool(g.user and g.user["role"] == "admin")
    my_reaction = None
    if g.user:
        if g.user["_id"] in p.get("reactions", {}).get("likes", []):
            my_reaction = "like"
        elif g.user["_id"] in p.get("reactions", {}).get("dislikes", []):
            my_reaction = "dislike"
    return render_template("post.html", post=p, tree=blog.comment_tree(p["comments"], show_all),
                           pending=sum(1 for c in p["comments"] if c["status"] == "pending"), my_reaction=my_reaction)


@app.post("/post/<slug>/comment")
def comment(slug):
    require_user()
    p = blog.get_post(slug) or abort(404)
    try:
        c = blog.add_comment(p["_id"], g.user, request.form.get("text", ""), request.form.get("parent_id") or None)
        flash("Коментар опубліковано" if c["status"] == "approved" else "Коментар надіслано на модерацію")
    except ValueError as e:
        flash(str(e))
    return redirect(url_for("post", slug=slug) + "#comments")


@app.route("/new", methods=["GET", "POST"])
def new_post():
    require_user(("author", "admin"))
    if request.method == "POST":
        try:
            p = blog.create_post(request.form, g.user)
            flash("Пост створено")
            return redirect(url_for("post", slug=p["slug"]))
        except (ValueError, blog.PyMongoError) as e:
            flash("Пост не збережено: " + str(e).split(",")[0])
    return render_template("post_form.html", post=None, categories=blog.categories(), form=request.form)


@app.route("/post/<slug>/edit", methods=["GET", "POST"])
def edit_post(slug):
    require_user(("author", "admin"))
    p = blog.get_post(slug) or abort(404)
    if request.method == "POST":
        cat = next((c for c in blog.categories() if c["_id"] == request.form["category"]), None)
        changes = {"title": request.form["title"].strip(), "content": request.form["content"].strip(),
                   "tags": [t.strip().lower() for t in request.form.get("tags", "").replace(",", " ").split() if t.strip()][:10],
                   "category": {"_id": cat["_id"], "name": cat["name"]}}
        try:
            v = blog.edit_post(p["_id"], changes, g.user["username"], request.form.get("comment", ""))
            flash(f"Збережено, поточна версія {v}")
            return redirect(url_for("post", slug=slug))
        except (ValueError, blog.PyMongoError) as e:
            flash("Не збережено: " + str(e).split(",")[0])
    return render_template("post_form.html", post=p, categories=blog.categories(), form=request.form)


@app.route("/post/<slug>/history", methods=["GET", "POST"])
def history(slug):
    p = blog.get_post(slug) or abort(404)
    if request.method == "POST":
        require_user(("author", "admin"))
        v = blog.restore(p["_id"], request.form["version"], g.user["username"])
        flash(f"Відновлено версію {request.form['version']}, поточна версія {v}")
        return redirect(url_for("history", slug=slug))
    return render_template("history.html", post=p, versions=blog.history(p["_id"]))


@app.route("/moderation", methods=["GET", "POST"])
def moderation():
    require_user(("admin",))
    if request.method == "POST":
        blog.moderate(request.form["post_id"], request.form["comment_id"], request.form["status"], g.user["username"])
        flash("Статус коментаря змінено")
        return redirect(url_for("moderation"))
    return render_template("moderation.html", queue=blog.moderation_queue(), stats=blog.comment_stats())


@app.route("/notifications", methods=["GET", "POST"])
def notifications():
    require_user()
    if request.method == "POST":
        flash(f"Позначено прочитаними: {blog.mark_read(g.user['_id'])}")
        return redirect(url_for("notifications"))
    return render_template("notifications.html", items=blog.notifications(g.user["_id"]))


@app.route("/map")
def map_page():
    return render_template("map.html")


@app.route("/analytics")
def analytics():
    return render_template("analytics.html", authors=blog.top_authors(), categories=blog.popular_categories(),
                           comments=blog.comment_stats())


@app.route("/charts/<name>.png")
def chart(name):
    if name not in charts.CHARTS:
        abort(404)
    return Response(charts.render(name), mimetype="image/png")


@app.route("/api-docs")
def api_docs():
    return render_template("api_docs.html")


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, threaded=True)
```

```html
{% extends "base.html" %}
{% block content %}
<div class="layout">
    <section>
        <form id="filters" class="filters">
            <input type="search" name="q" placeholder="Пошук за назвою та змістом…">
            <select name="category">
                <option value="">Усі категорії</option>
                {% for c in categories %}<option value="{{ c._id }}">{{ c.name }}</option>{% endfor %}
            </select>
            <select name="sort">
                <option value="new">Спочатку нові</option>
                <option value="popular">Найпопулярніші</option>
                <option value="liked">Найбільше лайків</option>
            </select>
            <button>Знайти</button>
        </form>
        <div id="active-tags" class="active-tags"></div>
        <div id="summary" class="muted"></div>
        <div id="posts"></div>
        <div id="pager" class="pager"></div>
    </section>
    <aside>
        <h3>Теги</h3>
        <p class="muted small">Оберіть кілька тегів. Режим:
            <label><input type="radio" name="mode" value="all" checked> усі (І)</label>
            <label><input type="radio" name="mode" value="any"> будь-який (АБО)</label></p>
        <div class="tags">
            {% for t in tags %}<a class="tag" href="#" data-tag="{{ t }}">#{{ t }}</a>{% endfor %}
        </div>
        <h3>Категорії</h3>
        <ul class="cats">
            {% for c in categories %}<li><span class="dot" style="background:{{ c.color }}"></span>
                <a href="#" data-category="{{ c._id }}">{{ c.name }}</a></li>{% endfor %}
        </ul>
    </aside>
</div>
{% endblock %}
{% block scripts %}<script>initPostList();</script>{% endblock %}
```

![alt text](image-10.png)
![alt text](image-11.png)
![alt text](image-12.png)

---

# 3. Рівень 2

## 3.1 Система тегів і пошук за кількома тегами

Теги — масив рядків у пості з multikey-індексом `ix_tags_date`. Підтримано два режими: **усі** вибрані теги (`$all`) і **будь-який** з них (`$in`). Також показано хмару тегів і ранжування за кількістю збігів (`$setIntersection`) — основа для блоку «схожі пости». У вебінтерфейсі теги вибираються кліком, режим «І / АБО» — перемикачем.

## 3.2 Повнотекстовий пошук

Text-індекс `txt_posts` з вагами (назва 10, теги 5, зміст 1); MongoDB не має стемера для української мови, тому `default_language: "none"`. Результати сортуються за `textScore`, підтримуються фрази в лапках і виключення слів мінусом; пошук можна поєднувати з тегами і категорією. Для пошуку за частиною слова використано регулярний вираз.

```javascript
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
```

![alt text](image-13.png)
![alt text](image-14.png)
![alt text](image-15.png)

![alt text](image-16.png)
![alt text](image-17.png)

## 3.3 Пагінація через агрегаційний pipeline

`$facet` ділить потік на дві гілки: `meta` рахує загальну кількість, `items` бере потрібну сторінку (`$skip` + `$limit`), тож сторінка і кількість сторінок повертаються **одним запитом**. Так працює `GET /api/posts`. Додатково реалізовано курсорну (keyset) пагінацію: наступна сторінка вибирається умовою `published_at < останнього`, і індекс одразу переходить до потрібного місця — на сторінці 5 переглядається 10 ключів індексу замість 50 при `$skip`.

```javascript
// Рівень 2. Пагінація списку постів через агрегаційний pipeline
load("/lab07/lib/common.js");

title("Рівень 2. Пагінація");

// Одна сторінка + загальна кількість за ОДИН запит: $facet ділить потік на дві гілки
function page(n, size, filter) {
  return db.posts.aggregate([
    { $match: Object.assign({ status: "published" }, filter || {}) },
    { $sort: { published_at: -1, _id: -1 } },
    { $facet: {
        meta: [{ $count: "total" }],
        items: [{ $skip: (n - 1) * size }, { $limit: size },
                { $project: { _id: 0, title: 1, author: "$author.full_name", published_at: 1, views: "$statistics.views" } }]
    } },
    { $project: { items: 1, total: { $first: "$meta.total" } } },
    { $set: { page: n, size: size, pages: { $ceil: { $divide: ["$total", size] } } } }
  ]).next();
}

step("1. Сторінка 1 з 10 постів ($facet: дані + загальна кількість)");
let p = page(1, 10);
print("Сторінка " + p.page + " з " + p.pages + ", усього постів: " + p.total);
tbl(p.items, ["published_at", "title", "author", "views"]);

step("2. Сторінка 3");
p = page(3, 10);
print("Сторінка " + p.page + " з " + p.pages);
tbl(p.items, ["published_at", "title", "author", "views"]);

step("3. Пагінація з фільтром: категорія «Харчування», по 4 на сторінку");
p = page(2, 4, { "category._id": "kharchuvannia" });
print("Сторінка " + p.page + " з " + p.pages + ", постів у категорії: " + p.total);
tbl(p.items, ["published_at", "title"]);

step("4. Курсорна (keyset) пагінація: наступна сторінка після останнього елемента, без $skip");
// Для великих колекцій $skip перебирає всі пропущені документи; курсор використовує індекс одразу з потрібного місця
const first = db.posts.find({ status: "published" }, { title: 1, published_at: 1 }).sort({ published_at: -1, _id: -1 }).limit(5).toArray();
const last = first[first.length - 1];
const next = db.posts.find({ status: "published", $or: [
  { published_at: { $lt: last.published_at } },
  { published_at: last.published_at, _id: { $lt: last._id } }
] }, { title: 1, published_at: 1 }).sort({ published_at: -1, _id: -1 }).limit(5).toArray();
print("Остання на сторінці 1: " + d(last.published_at) + " " + last.title);
tbl(next, ["published_at", "title"]);

step("5. Порівняння: $skip проти курсора на сторінці 5 (по 10)");
const viaSkip = planStats(db.posts.find({ status: "published" }).sort({ published_at: -1 }).skip(40).limit(10).explain("executionStats"));
const cursorDate = db.posts.find({ status: "published" }).sort({ published_at: -1 }).skip(39).limit(1).next().published_at;
const viaCursor = planStats(db.posts.find({ status: "published", published_at: { $lt: cursorDate } }).sort({ published_at: -1 }).limit(10).explain("executionStats"));
tbl([Object.assign({ method: "skip(40).limit(10)" }, viaSkip), Object.assign({ method: "published_at < курсор" }, viaCursor)]);
```

![alt text](image-18.png)
![alt text](image-19.png)

## 3.4 Рейтинг: лайки і дизлайки

Кожен користувач може поставити один голос. Id користувачів зберігаються в масивах `reactions.likes` / `reactions.dislikes`, а лічильники — у `statistics`. Умова у фільтрі (`reactions.likes: { $ne: user }`) робить операцію атомарною: повторний лайк нічого не змінює (`modifiedCount = 0`), навіть якщо два запити прийдуть одночасно; дизлайк знімає лайк. Рейтинг — частка лайків серед усіх голосів.

## 3.5 Статистика переглядів

Перегляд збільшує `statistics.views` оператором `$inc` і лічильник дня в bucket-документі `post_views` (`{post_id, month, days: {"01": n, …}, total}`) з `upsert` — новий місяць автоматично створює новий документ. Помісячна статистика блогу рахується з `post_views` без сканування постів. На сайті перегляд зараховується один раз за сесію браузера.

```javascript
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
```

![alt text](image-20.png)
![alt text](image-21.png)

## 3.6 Модерація коментарів

Новий коментар читача має статус `pending` і бачить його лише адміністратор. Черга модерації — `$unwind` коментарів зі статусом `pending` (індекс `ix_comment_status`). Статус змінюється двома способами: конвеєром оновлення з `$map` (заодно перераховується `comments_count`) і позиційним оператором `$[elem]` з `arrayFilters` (масове відхилення рекламних коментарів). На сторінці «Модерація» адміністратор схвалює або відхиляє коментарі кнопками.

```javascript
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
```

![alt text](image-22.png)
![alt text](image-23.png)

![alt text](image-24.png)

## 3.7 Форма додавання постів

Сторінка «+ Новий пост» (доступна авторам і адміністратору): назва, категорія, теги через кому, текст, необов'язкове місце з координатами, статус (опублікувати / чернетка). Slug будується транслітерацією назви за правилами КМУ; якщо такий уже є — додається суфікс. Некоректні дані відхиляє валідатор `$jsonSchema`, і користувач бачить повідомлення.

![alt text](image-25.png)
![alt text](image-26.png)

---

# 4. Рівень 3

## 4.1 Версіонування постів

Перед кожним редагуванням знімок редагованих полів (назва, анотація, текст, теги, категорія) копіюється в `post_versions`, а `version` посту збільшується. Обидві дії виконуються в одній транзакції; оновлення застосовується лише до документа з очікуваною версією (оптимістичне блокування), тому одночасні редагування не перезапишуть одне одного. Відновлення старої версії — теж нова версія, історія не губиться. Якщо зміна порушує схему (назва з 2 символів), транзакція скасовується повністю — запис історії не з'являється. На сайті — кнопки «Редагувати» і «Історія змін» з відновленням будь-якої версії.

```javascript
// Версіонування постів (спільна логіка для mongosh-скриптів; у вебзастосунку те саме реалізовано в web_app/blog.py).
// Перед кожним редагуванням знімок редагованих полів (title, excerpt, content, tags, category) копіюється
// в колекцію post_versions, а в пості збільшується version. Обидві дії — в одній транзакції.

var EDITABLE = ["title", "excerpt", "content", "tags", "category"];

function editPost(postId, changes, editor, comment) {
  const session = db.getMongo().startSession();
  let newVersion;
  try {
    session.withTransaction(() => {
      const sdb = session.getDatabase(db.getName());
      const cur = sdb.posts.findOne({ _id: postId });
      if (!cur) throw new Error("Пост не знайдено");
      const snapshot = {};
      EDITABLE.forEach(f => { snapshot[f] = cur[f]; });
      const changed = Object.keys(changes).filter(f => JSON.stringify(cur[f]) !== JSON.stringify(changes[f]));
      if (changed.length === 0) { newVersion = cur.version; return; }
      sdb.post_versions.insertOne({ post_id: postId, version: cur.version, snapshot,
                                    edited_by: editor, edited_at: new Date(), comment: comment || "",
                                    changed_fields: changed });
      const r = sdb.posts.updateOne({ _id: postId, version: cur.version },           // оптимістичне блокування
        { $set: Object.assign({}, changes, { updated_at: new Date() }), $inc: { version: NumberInt(1) } });
      if (r.modifiedCount !== 1) throw new Error("Пост змінив хтось інший — повторіть редагування");
      newVersion = cur.version + 1;
    });
  } finally { session.endSession(); }
  return newVersion;
}

function restoreVersion(postId, version, editor) {
  const v = db.post_versions.findOne({ post_id: postId, version: version });
  if (!v) throw new Error("Версії " + version + " немає");
  return editPost(postId, v.snapshot, editor, "відновлено версію " + version);
}

function history(postId) {
  const cur = db.posts.findOne({ _id: postId }, { version: 1, updated_at: 1, title: 1 });
  return db.post_versions.find({ post_id: postId }).sort({ version: 1 }).toArray()
    .map(v => ({ version: v.version, title: v.snapshot.title, changed_next: v.changed_fields.join(", "),
                 edited_by: v.edited_by, comment: v.comment }))
    .concat([{ version: cur.version, title: cur.title, changed_next: "(поточна)", edited_by: "", comment: "" }]);
}
```

```javascript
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
```

![alt text](image-31.png)
![alt text](image-32.png)

![alt text](image-29.png)
![alt text](image-30.png)

## 4.2 Вкладені коментарі (рекурсивна структура)

Коментарі зберігаються плоским масивом, а дерево задають два поля: `parent_id` і **матеріалізований шлях** `path` (`id_кореня/id_відповіді/…`) з `depth`. Це дає:

- рекурсивну побудову дерева функцією `buildTree` (у вебзастосунку — `comment_tree`, а шаблон виводить його рекурсивним макросом Jinja);
- вибір усієї гілки одним запитом — умова «`path` починається з id кореня»;
- додавання відповіді будь-якої глибини простим `$push` без складних позиційних операторів;
- рекурсивний підрахунок відповідей оператором `$graphLookup`.

```javascript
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
```

![alt text](image-27.png)
![alt text](image-28.png)

## 4.3 Сповіщення авторам

Коментар і сповіщення створюються в одній транзакції: автор посту отримує сповіщення про коментар (крім власних), автор батьківського коментаря — про відповідь. Індекс `{user_id, read, created_at}` швидко рахує непрочитані для «дзвіночка» в шапці сайту; після прочитання ставиться `read_at`, і TTL-індекс видаляє такі сповіщення через 30 днів. Показано також отримання нових сповіщень у реальному часі через **Change Stream** (`watch()`).

```javascript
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
```

![alt text](image-33.png)

![alt text](image-34.png)

## 4.4 Геолокація постів

Пости про тренування на свіжому повітрі, змагання і події мають точку GeoJSON (місця Луцька: філії клубу, стадіон «Авангард», парк, набережна Стиру, замок) з індексом `2dsphere`. Запити: `$near` (у радіусі 1 км від найближчого), `$geoNear` з відстанню, `$geoWithin` з колом (`$centerSphere`) і полігоном. Сторінка «Мапа» шукає пости поблизу обраної точки через `GET /api/posts/near`.

```javascript
// Рівень 3. Геолокація постів і пошук за координатами
load("/lab07/lib/common.js");

title("Рівень 3. Геолокація постів");

const here = { type: "Point", coordinates: [25.3244, 50.7393] };       // Театральний майдан, Луцьк

step("1. Пости з геолокацією в межах 1 км, від найближчого ($near, індекс 2dsphere)");
tbl(db.posts.find({ status: "published", location: { $near: { $geometry: here, $maxDistance: 1000 } } },
                  { title: 1, "location.place": 1 }).limit(8), ["title", "location.place"]);

step("2. Відстань до кожного місця ($geoNear) і кількість постів про нього");
tbl(db.posts.aggregate([
  { $geoNear: { near: here, distanceField: "dist", spherical: true, query: { status: "published" } } },
  { $group: { _id: "$location.place", posts: { $sum: 1 }, distance_m: { $min: "$dist" } } },
  { $sort: { distance_m: 1 } },
  { $project: { _id: 0, place: "$_id", posts: 1, distance_m: { $round: ["$distance_m", 0] } } }
]), ["place", "distance_m", "posts"]);

step("3. Пости в радіусі 700 м від Східної філії ($geoWithin + $centerSphere)");
tbl(db.posts.find({ location: { $geoWithin: { $centerSphere: [[25.3552, 50.7536], 0.7 / 6378.1] } } },
                  { title: 1, "location.place": 1 }), ["title", "location.place"]);

step("4. Пости в межах полігона «історичний центр» ($geoWithin + Polygon)");
tbl(db.posts.find({ location: { $geoWithin: { $geometry: { type: "Polygon", coordinates: [[
  [25.3100, 50.7330], [25.3330, 50.7330], [25.3330, 50.7420], [25.3100, 50.7420], [25.3100, 50.7330]]] } } } },
                  { title: 1, "location.place": 1 }), ["title", "location.place"]);

step("5. Найближчі 3 пости до точки, яку вводить користувач на сторінці «Мапа» (Вокзальна філія)");
tbl(db.posts.aggregate([
  { $geoNear: { near: { type: "Point", coordinates: [25.3010, 50.7612] }, distanceField: "dist", spherical: true } },
  { $limit: 3 },
  { $project: { _id: 0, title: 1, place: "$location.place", distance_m: { $round: ["$dist", 0] } } }
]), ["title", "place", "distance_m"]);

step("План: GEO_NEAR_2DSPHERE з індексу geo_location");
print(planStats(db.posts.find({ location: { $near: { $geometry: here } } }).limit(1).explain("executionStats")).plan);
```

![alt text](image-36.png)
![alt text](image-37.png)

![alt text](image-35.png)

## 4.5 Аналітична панель з візуалізацією

Сторінка «Аналітика»: ключові показники, п'ять графіків і таблиці топ-авторів і категорій. Графіки будує сервер бібліотекою matplotlib з результатів агрегаційних запитів (`charts.py`) і віддає як PNG — браузеру не потрібні сторонні бібліотеки.

```python
"""Графіки для аналітичної панелі (matplotlib -> PNG). Дані беруться з агрегаційних запитів blog.py."""
import io

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

import blog
from cache import cached

BLUE = "#1f5fa8"
plt.rcParams.update({"font.size": 10, "axes.spines.top": False, "axes.spines.right": False})


def to_png(fig):
    buf = io.BytesIO()
    fig.tight_layout()
    fig.savefig(buf, format="png", dpi=110)
    plt.close(fig)
    return buf.getvalue()


def views_by_month():
    data = blog.views_by_month()
    fig, ax = plt.subplots(figsize=(4.8, 3.2))
    ax.plot([d["_id"] for d in data], [d["views"] for d in data], marker="o", color=BLUE)
    ax.fill_between(range(len(data)), [d["views"] for d in data], alpha=0.12, color=BLUE)
    ax.set_title("Перегляди по місяцях")
    ax.grid(axis="y", alpha=0.3)
    return to_png(fig)


def categories():
    data = blog.popular_categories()
    fig, ax = plt.subplots(figsize=(4.8, 3.3))
    names = [d["name"] for d in data][::-1]
    ax.barh(names, [d["posts"] for d in data][::-1], color=BLUE)
    ax.set_title("Пости за категоріями")
    ax.set_xlabel("кількість постів")
    return to_png(fig)


def authors():
    data = blog.top_authors()
    fig, ax = plt.subplots(figsize=(4.8, 3.3))
    names = [d["name"] for d in data][::-1]
    ax.barh(names, [d["views"] for d in data][::-1], color="#2e7d32")
    ax.set_title("Автори: сумарні перегляди")
    return to_png(fig)


def comments():
    data = blog.comment_stats()["by_status"]
    labels = {"approved": "схвалено", "pending": "очікує", "rejected": "відхилено"}
    colors = {"approved": "#2e7d32", "pending": "#f9a825", "rejected": "#c62828"}
    keys = [k for k in ("approved", "pending", "rejected") if k in data]
    fig, ax = plt.subplots(figsize=(4.8, 3.2))
    ax.pie([data[k] for k in keys], labels=[f"{labels[k]} ({data[k]})" for k in keys],
           colors=[colors[k] for k in keys], startangle=90, wedgeprops={"width": 0.45})
    ax.set_title("Коментарі за статусом")
    return to_png(fig)


def tags():
    data = blog.tag_cloud(12)
    fig, ax = plt.subplots(figsize=(4.8, 3.2))
    ax.barh([d["_id"] for d in data][::-1], [d["posts"] for d in data][::-1], color="#6a1b9a")
    ax.set_title("Популярні теги")
    return to_png(fig)


CHARTS = {"views": views_by_month, "categories": categories, "authors": authors, "comments": comments, "tags": tags}


@cached("stats:chart", ttl=120)
def render(name):
    return CHARTS[name]()
```

![alt text](image-38.png)
![alt text](image-39.png)

## 4.6 RESTful API

API (`api.py`) використовує ресурси й HTTP-методи за призначенням: `GET` — читання, `POST` — створення, `PUT` — редагування (нова версія), `PATCH` — зміна статусу коментаря, `DELETE` — очищення кешу. Помилки мають правильні коди: 400 (некоректні дані або порушення схеми), 401 (не вказано користувача), 403 (немає прав), 404 (не знайдено). Список ресурсів — на сторінці «REST API». Сценарій `tools/api_demo.py` виконує всі запити всередині контейнера, тому нічого не треба ставити на комп'ютер:

```bash
docker compose exec web python /tools/api_demo.py
```

```python
"""RESTful API блогу: JSON, HTTP-методи відповідають діям, коди відповіді — стандартні (200, 201, 400, 404).
Поточний користувач для операцій запису передається заголовком X-User (username)."""
from flask import Blueprint, jsonify, request

import blog
from cache import cache

api = Blueprint("api", __name__, url_prefix="/api")


def current_user():
    user = blog.get_user(request.headers.get("X-User") or request.cookies.get("user") or "")
    if not user:
        raise PermissionError("Вкажіть користувача заголовком X-User")
    return user


@api.errorhandler(PermissionError)
def forbidden(e):
    return jsonify(error=str(e)), 401


@api.errorhandler(ValueError)
def bad_request(e):
    return jsonify(error=str(e)), 400


@api.errorhandler(LookupError)
def missing(e):
    return jsonify(error=str(e)), 404


@api.errorhandler(blog.PyMongoError)
def db_error(e):
    return jsonify(error="Помилка бази даних: " + str(e).split(",")[0]), 400


def not_found():
    return jsonify(error="Не знайдено"), 404


# ------------------------------------------------------------------ пости

@api.get("/posts")
def posts():
    """GET /api/posts?page=1&size=10&q=текст&tags=сон,розтяжка&tag_mode=all|any&category=yoga&author=o_lisova&sort=new|popular|liked"""
    tags = tuple(t for t in request.args.get("tags", "").split(",") if t)
    data = blog.list_posts(page=max(1, request.args.get("page", 1, type=int)),
                           size=min(50, request.args.get("size", 10, type=int)),
                           q=request.args.get("q", "").strip(), tags=tags,
                           tag_mode=request.args.get("tag_mode", "all"),
                           category=request.args.get("category", ""), author=request.args.get("author", ""),
                           sort=request.args.get("sort", "new"))
    return jsonify(blog.to_json(data))


@api.post("/posts")
def create_post():
    post = blog.create_post(request.get_json(force=True), current_user())
    return jsonify(blog.to_json({"_id": post["_id"], "slug": post["slug"]})), 201


@api.get("/posts/<slug>")
def get_post(slug):
    post = blog.get_post(slug)
    if not post:
        return not_found()
    post.pop("reactions", None)
    post["comments"] = blog.comment_tree(post["comments"])
    return jsonify(blog.to_json(post))


@api.put("/posts/<post_id>")
def edit_post(post_id):
    """Редагування з версіонуванням: тіло {title, content, excerpt, tags, comment}"""
    user = current_user()
    data = request.get_json(force=True)
    changes = {k: data[k] for k in ("title", "content", "excerpt", "tags") if k in data}
    version = blog.edit_post(post_id, changes, user["username"], data.get("comment", ""))
    return jsonify(version=version)


@api.get("/posts/<post_id>/history")
def history(post_id):
    return jsonify(blog.to_json(blog.history(post_id)))


@api.post("/posts/<post_id>/restore/<int:version>")
def restore(post_id, version):
    return jsonify(version=blog.restore(post_id, version, current_user()["username"]))


@api.post("/posts/<post_id>/view")
def view(post_id):
    blog.add_view(post_id)
    return "", 204


@api.post("/posts/<post_id>/reactions")
def react(post_id):
    """Тіло {"type": "like" | "dislike"}"""
    kind = request.get_json(force=True).get("type")
    if kind not in ("like", "dislike"):
        raise ValueError("type має бути like або dislike")
    return jsonify(blog.react(post_id, current_user()["_id"], kind))


@api.post("/posts/<post_id>/comments")
def comment(post_id):
    """Тіло {"text": "...", "parent_id": "<id коментаря або null>"}"""
    data = request.get_json(force=True)
    c = blog.add_comment(post_id, current_user(), data.get("text", ""), data.get("parent_id"))
    return jsonify(blog.to_json(c)), 201


@api.patch("/posts/<post_id>/comments/<comment_id>")
def moderate(post_id, comment_id):
    """Модерація (лише admin): тіло {"status": "approved" | "rejected"}"""
    user = current_user()
    if user["role"] != "admin":
        return jsonify(error="Модерувати може лише адміністратор"), 403
    return jsonify(status=blog.moderate(post_id, comment_id, request.get_json(force=True).get("status"), user["username"]))


@api.get("/moderation")
def moderation():
    return jsonify(blog.to_json(blog.moderation_queue()))


@api.get("/posts/near")
def near():
    """GET /api/posts/near?lat=50.7472&lng=25.3254&radius=2 (км)"""
    return jsonify(blog.to_json(blog.near(request.args.get("lng", type=float), request.args.get("lat", type=float),
                                          request.args.get("radius", 2.0, type=float))))


# ------------------------------------------------------------------ довідники, сповіщення, статистика

@api.get("/categories")
def categories():
    return jsonify(blog.to_json(blog.categories()))


@api.get("/tags")
def tags():
    return jsonify(blog.to_json(blog.tag_cloud(50)))


@api.get("/users")
def users():
    return jsonify(blog.to_json(blog.users()))


@api.get("/notifications")
def notifications():
    user = current_user()
    return jsonify(unread=blog.unread_count(user["_id"]), items=blog.to_json(blog.notifications(user["_id"])))


@api.post("/notifications/read")
def notifications_read():
    return jsonify(marked=blog.mark_read(current_user()["_id"]))


@api.get("/stats/<name>")
def stats(name):
    funcs = {"top-authors": blog.top_authors, "categories": blog.popular_categories,
             "comments": blog.comment_stats, "views": blog.views_by_month, "tags": blog.tag_cloud}
    if name not in funcs:
        return not_found()
    return jsonify(blog.to_json(funcs[name]()))


@api.get("/cache")
def cache_stats():
    return jsonify(cache.stats())


@api.delete("/cache")
def cache_clear():
    cache.invalidate("")
    return jsonify(cleared=True)
```

```python
"""Робота з базою даних блогу: усі запити до MongoDB зібрано тут, сторінки і REST API лише викликають ці функції."""
import os
import re
from datetime import datetime, timezone
from math import ceil

from bson import ObjectId
from pymongo import MongoClient, ReturnDocument
from pymongo.errors import PyMongoError

from cache import cache, cached

client = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017/?directConnection=true"))
db = client[os.environ.get("MONGO_DB", "sportblog")]

POST_LIST_FIELDS = {"title": 1, "slug": 1, "excerpt": 1, "author": 1, "category": 1, "tags": 1,
                    "statistics": 1, "published_at": 1, "location.place": 1}

TRANSLIT = dict(zip("абвгґдеєжзиіїйклмнопрстуфхцчшщьюя",
                    ["a", "b", "v", "h", "g", "d", "e", "ie", "zh", "z", "y", "i", "i", "i", "k", "l", "m", "n", "o",
                     "p", "r", "s", "t", "u", "f", "kh", "ts", "ch", "sh", "shch", "", "iu", "ia"]))


def now():
    return datetime.now(timezone.utc)


def slugify(text):
    text = re.sub(r"['’ʼ]", "", text.lower())
    text = "".join(TRANSLIT.get(ch, ch) for ch in text)
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def oid(value):
    return value if isinstance(value, ObjectId) else ObjectId(str(value))


# ------------------------------------------------------------------ користувачі та категорії

def users():
    return list(db.users.find({}, {"password_hash": 0}).sort([("role", 1), ("full_name", 1)]))


def get_user(username):
    return db.users.find_one({"username": username}, {"password_hash": 0})


@cached("categories", ttl=300)
def categories():
    return list(db.categories.find().sort("name", 1))


# ------------------------------------------------------------------ список постів (пагінація, фільтри, пошук)

@cached("posts", ttl=30)
def list_posts(page=1, size=10, q="", tags=(), tag_mode="all", category="", author="", sort="new"):
    match = {"status": "published"}
    if q:
        match["$text"] = {"$search": q}
    if tags:
        match["tags"] = {"$all" if tag_mode == "all" else "$in": list(tags)}
    if category:
        match["category._id"] = category
    if author:
        match["author.username"] = author
    order = {"new": {"published_at": -1, "_id": -1},
             "popular": {"statistics.views": -1, "_id": -1},
             "liked": {"statistics.likes": -1, "_id": -1}}.get(sort, {"published_at": -1, "_id": -1})
    if q:
        order = {"score": {"$meta": "textScore"}, **order}
    projection = dict(POST_LIST_FIELDS)
    if q:
        projection["score"] = {"$meta": "textScore"}
    result = next(db.posts.aggregate([
        {"$match": match},
        {"$sort": order},
        {"$facet": {
            "meta": [{"$count": "total"}],
            "items": [{"$skip": (page - 1) * size}, {"$limit": size}, {"$project": projection}],
        }},
    ]))
    total = result["meta"][0]["total"] if result["meta"] else 0
    return {"items": result["items"], "total": total, "page": page, "size": size, "pages": max(1, ceil(total / size))}


def all_tags():
    return [t["_id"] for t in db.posts.aggregate([
        {"$match": {"status": "published"}}, {"$unwind": "$tags"},
        {"$group": {"_id": "$tags", "n": {"$sum": 1}}}, {"$sort": {"n": -1, "_id": 1}}])]


# ------------------------------------------------------------------ один пост, коментарі

def get_post(slug):
    return db.posts.find_one({"slug": slug})


def comment_tree(comments, show_all=False):
    """Рекурсивно будує дерево з плоского масиву коментарів (parent_id). Читач бачить лише схвалені."""
    visible = [c for c in comments if show_all or c["status"] == "approved"]
    ids = {c["_id"] for c in visible}

    def children(parent_id):
        return [{"comment": c, "replies": children(c["_id"])}
                for c in sorted(visible, key=lambda c: c["created_at"])
                if c.get("parent_id") == parent_id and (parent_id is None or parent_id in ids)]
    return children(None)


def add_view(post_id):
    post_id = oid(post_id)
    day = now()
    db.posts.update_one({"_id": post_id}, {"$inc": {"statistics.views": 1}})
    db.post_views.update_one({"post_id": post_id, "month": day.strftime("%Y-%m")},
                             {"$inc": {"days." + day.strftime("%d"): 1, "total": 1}}, upsert=True)


def react(post_id, user_id, kind):
    """Лайк або дизлайк: один голос від користувача; протилежний голос знімається."""
    post_id, user_id = oid(post_id), oid(user_id)
    mine, other = ("likes", "dislikes") if kind == "like" else ("dislikes", "likes")
    db.posts.update_one({"_id": post_id, "reactions." + other: user_id},
                        {"$pull": {"reactions." + other: user_id}, "$inc": {"statistics." + other: -1}})
    db.posts.update_one({"_id": post_id, "reactions." + mine: {"$ne": user_id}},
                        {"$addToSet": {"reactions." + mine: user_id}, "$inc": {"statistics." + mine: 1}})
    cache.invalidate("posts", "stats")
    return db.posts.find_one({"_id": post_id}, {"statistics": 1})["statistics"]


def create_post(data, user):
    title = data["title"].strip()
    content = data["content"].strip()
    category = db.categories.find_one({"_id": data["category"]})
    if not category:
        raise ValueError("Невідома категорія")
    tags = [t.strip().lower() for t in re.split(r"[,\s]+", data.get("tags", "")) if t.strip()][:10]
    slug = slugify(title)
    if db.posts.count_documents({"slug": slug}):
        slug += "-" + now().strftime("%H%M%S")
    status = data.get("status", "published")
    post = {
        "title": title, "slug": slug, "content": content,
        "excerpt": (content[:160].rsplit(" ", 1)[0] + "…") if len(content) > 160 else content,
        "author": {"user_id": user["_id"], "username": user["username"], "full_name": user["full_name"]},
        "category": {"_id": category["_id"], "name": category["name"]},
        "tags": list(dict.fromkeys(tags)), "status": status,
        "statistics": {"views": 0, "likes": 0, "dislikes": 0, "comments_count": 0},
        "reactions": {"likes": [], "dislikes": []}, "comments": [], "version": 1,
        "created_at": now(), "published_at": now() if status == "published" else None, "updated_at": now(),
    }
    if data.get("lat") and data.get("lng"):
        post["location"] = {"type": "Point", "coordinates": [float(data["lng"]), float(data["lat"])],
                            "place": data.get("place") or "Місце на мапі"}
    db.posts.insert_one(post)
    cache.invalidate("posts", "stats")
    return post


# ------------------------------------------------------------------ версіонування

EDITABLE = ("title", "excerpt", "content", "tags", "category")


def edit_post(post_id, changes, editor, comment=""):
    """Знімок поточних полів -> post_versions, потім оновлення посту і version+1. Усе в одній транзакції."""
    post_id = oid(post_id)
    with client.start_session() as session:
        def txn(s):
            cur = db.posts.find_one({"_id": post_id}, session=s)
            changed = [f for f in changes if cur.get(f) != changes[f]]
            if not changed:
                return cur["version"]
            db.post_versions.insert_one({
                "post_id": post_id, "version": cur["version"], "snapshot": {f: cur.get(f) for f in EDITABLE},
                "edited_by": editor, "edited_at": now(), "comment": comment, "changed_fields": changed}, session=s)
            r = db.posts.update_one({"_id": post_id, "version": cur["version"]},
                                    {"$set": {**changes, "updated_at": now()}, "$inc": {"version": 1}}, session=s)
            if r.modified_count != 1:
                raise ValueError("Пост змінив хтось інший — повторіть редагування")
            return cur["version"] + 1
        version = session.with_transaction(txn)
    cache.invalidate("posts", "stats")
    return version


def history(post_id):
    return list(db.post_versions.find({"post_id": oid(post_id)}).sort("version", -1))


def restore(post_id, version, editor):
    v = db.post_versions.find_one({"post_id": oid(post_id), "version": int(version)})
    if not v:
        raise ValueError("Такої версії немає")
    return edit_post(post_id, v["snapshot"], editor, f"відновлено версію {version}")


# ------------------------------------------------------------------ коментарі, сповіщення, модерація

def add_comment(post_id, user, text, parent_id=None):
    """Коментар (status=pending) + сповіщення автору посту / автору батьківського коментаря — в одній транзакції."""
    post_id = oid(post_id)
    text = text.strip()
    if len(text) < 2:
        raise ValueError("Коментар надто короткий")
    with client.start_session() as session:
        def txn(s):
            post = db.posts.find_one({"_id": post_id}, {"title": 1, "author": 1, "comments": 1}, session=s)
            parent = next((c for c in post["comments"] if str(c["_id"]) == str(parent_id)), None) if parent_id else None
            cid = ObjectId()
            comment = {
                "_id": cid, "parent_id": parent["_id"] if parent else None,
                "path": f"{parent['path']}/{cid}" if parent else str(cid),
                "depth": parent["depth"] + 1 if parent else 0,
                "author": {"user_id": user["_id"], "username": user["username"]},
                "text": text, "status": "approved" if user["role"] == "admin" else "pending", "created_at": now(),
            }
            if comment["depth"] > 5:
                raise ValueError("Занадто глибока вкладеність")
            db.posts.update_one({"_id": post_id}, {"$push": {"comments": comment}}, session=s)
            notes = []
            if post["author"]["user_id"] != user["_id"]:
                notes.append({"user_id": post["author"]["user_id"], "type": "comment",
                              "message": f"{user['username']} прокоментував «{post['title']}»"})
            if parent and parent["author"]["user_id"] not in (user["_id"], post["author"]["user_id"]):
                notes.append({"user_id": parent["author"]["user_id"], "type": "reply",
                              "message": f"{user['username']} відповів на ваш коментар до «{post['title']}»"})
            for n in notes:
                n.update({"post_id": post_id, "comment_id": cid, "read": False, "created_at": now()})
                db.notifications.insert_one(n, session=s)
            return comment
        return session.with_transaction(txn)


def moderation_queue():
    return list(db.posts.aggregate([
        {"$match": {"comments.status": "pending"}},
        {"$unwind": "$comments"},
        {"$match": {"comments.status": "pending"}},
        {"$sort": {"comments.created_at": 1}},
        {"$project": {"post_id": "$_id", "title": 1, "slug": 1, "comment": "$comments"}},
    ]))


def moderate(post_id, comment_id, status, moderator):
    if status not in ("approved", "rejected", "pending"):
        raise ValueError("Невідомий статус")
    post = db.posts.find_one_and_update(
        {"_id": oid(post_id), "comments._id": oid(comment_id)},
        {"$set": {"comments.$[c].status": status, "comments.$[c].moderated_by": moderator,
                  "comments.$[c].moderated_at": now()}},
        array_filters=[{"c._id": oid(comment_id)}], return_document=ReturnDocument.AFTER)
    if post is None:
        raise LookupError("Коментар не знайдено в цьому пості")
    approved = sum(1 for c in post["comments"] if c["status"] == "approved")
    db.posts.update_one({"_id": post["_id"]}, {"$set": {"statistics.comments_count": approved}})
    cache.invalidate("posts", "stats")
    return status


def notifications(user_id, limit=30):
    return list(db.notifications.find({"user_id": oid(user_id)}).sort("created_at", -1).limit(limit))


def unread_count(user_id):
    return db.notifications.count_documents({"user_id": oid(user_id), "read": False})


def mark_read(user_id):
    return db.notifications.update_many({"user_id": oid(user_id), "read": False},
                                        {"$set": {"read": True, "read_at": now()}}).modified_count


# ------------------------------------------------------------------ геолокація

def near(lng, lat, radius_km=2.0, limit=20):
    return list(db.posts.aggregate([
        {"$geoNear": {"near": {"type": "Point", "coordinates": [lng, lat]}, "distanceField": "distance",
                      "maxDistance": radius_km * 1000, "spherical": True, "query": {"status": "published"}}},
        {"$limit": limit},
        {"$project": {"title": 1, "slug": 1, "location": 1, "distance": {"$round": ["$distance", 0]},
                      "category": 1}},
    ]))


# ------------------------------------------------------------------ статистика (аналітична панель)

@cached("stats:top_authors", ttl=120)
def top_authors(limit=10):
    return list(db.posts.aggregate([
        {"$match": {"status": "published"}},
        {"$group": {"_id": "$author.username", "name": {"$first": "$author.full_name"}, "posts": {"$sum": 1},
                    "views": {"$sum": "$statistics.views"}, "likes": {"$sum": "$statistics.likes"}}},
        {"$sort": {"posts": -1, "views": -1}}, {"$limit": limit}]))


@cached("stats:categories", ttl=120)
def popular_categories():
    return list(db.posts.aggregate([
        {"$match": {"status": "published"}},
        {"$group": {"_id": "$category._id", "name": {"$first": "$category.name"}, "posts": {"$sum": 1},
                    "views": {"$sum": "$statistics.views"}, "comments": {"$sum": "$statistics.comments_count"}}},
        {"$sort": {"posts": -1, "views": -1}}]))


@cached("stats:comments", ttl=120)
def comment_stats():
    r = next(db.posts.aggregate([
        {"$match": {"status": "published"}},
        {"$facet": {
            "totals": [{"$group": {"_id": None, "posts": {"$sum": 1}, "comments": {"$sum": {"$size": "$comments"}}}}],
            "by_status": [{"$unwind": "$comments"}, {"$group": {"_id": "$comments.status", "n": {"$sum": 1}}}],
            "by_depth": [{"$unwind": "$comments"}, {"$group": {"_id": "$comments.depth", "n": {"$sum": 1}}},
                         {"$sort": {"_id": 1}}],
        }}]))
    t = r["totals"][0]
    return {"posts": t["posts"], "comments": t["comments"], "avg": round(t["comments"] / t["posts"], 2),
            "by_status": {x["_id"]: x["n"] for x in r["by_status"]},
            "by_depth": {x["_id"]: x["n"] for x in r["by_depth"]}}


@cached("stats:views", ttl=120)
def views_by_month():
    return list(db.post_views.aggregate([
        {"$group": {"_id": "$month", "views": {"$sum": "$total"}}}, {"$sort": {"_id": 1}}]))


@cached("stats:tags", ttl=120)
def tag_cloud(limit=20):
    return list(db.posts.aggregate([
        {"$match": {"status": "published"}}, {"$unwind": "$tags"},
        {"$group": {"_id": "$tags", "posts": {"$sum": 1}}}, {"$sort": {"posts": -1, "_id": 1}}, {"$limit": limit}]))


def to_json(value):
    """ObjectId і дати -> рядки, щоб відповідь можна було віддати як JSON."""
    if isinstance(value, dict):
        return {k: to_json(v) for k, v in value.items()}
    if isinstance(value, list):
        return [to_json(v) for v in value]
    if isinstance(value, ObjectId):
        return str(value)
    if isinstance(value, datetime):
        return value.isoformat()
    return value


__all__ = ["db", "PyMongoError"]
```

![alt text](image-40.png)
![alt text](image-41.png)
![alt text](image-42.png)
![alt text](image-43.png)
![alt text](image-44.png)

![alt text](image-45.png)
![alt text](image-46.png)
![alt text](image-47.png)

## 4.7 Кешування популярних запитів

Кеш у пам'яті вебзастосунку (`cache.py`): статистика, стрічка й довідники кешуються з TTL (30–300 с), кількість записів обмежена (LRU). Кожна зміна даних (новий пост, коментар, лайк, модерація, редагування) **інвалідує** залежні записи за префіксом, тому користувач не бачить застарілих даних. Стан кешу — `GET /api/cache`.

```python
"""Кешування популярних запитів у пам'яті вебзастосунку.

Ключ кешу — назва запиту + його параметри. Кожен запис живе ttl секунд (TTL).
Коли дані змінюються (новий пост, коментар, лайк, модерація), застосунок викликає invalidate()
з префіксом — і всі залежні записи видаляються, тож користувач не бачить застарілих даних.
Кількість записів обмежена: при переповненні видаляється найстаріший (LRU).
"""
import threading
import time
from collections import OrderedDict
from functools import wraps


class TTLCache:

    def __init__(self, max_items=200):
        self.max_items = max_items
        self.items = OrderedDict()          # ключ -> (час завершення, значення)
        self.lock = threading.Lock()
        self.hits = 0
        self.misses = 0

    def get(self, key):
        with self.lock:
            item = self.items.get(key)
            if item is None or item[0] < time.time():
                self.misses += 1
                self.items.pop(key, None)
                return None
            self.items.move_to_end(key)     # нещодавно використаний
            self.hits += 1
            return item[1]

    def set(self, key, value, ttl):
        with self.lock:
            self.items[key] = (time.time() + ttl, value)
            self.items.move_to_end(key)
            while len(self.items) > self.max_items:
                self.items.popitem(last=False)

    def invalidate(self, *prefixes):
        with self.lock:
            for key in [k for k in self.items if k.startswith(prefixes)]:
                del self.items[key]

    def stats(self):
        total = self.hits + self.misses
        return {
            "items": len(self.items),
            "hits": self.hits,
            "misses": self.misses,
            "hit_rate": round(self.hits / total * 100, 1) if total else 0.0,
            "keys": list(self.items.keys())[-10:],
        }


cache = TTLCache()


def cached(prefix, ttl=60):
    """Декоратор: результат функції кешується за її аргументами."""
    def decorator(func):
        @wraps(func)
        def wrapper(*args, **kwargs):
            key = prefix + ":" + repr(args) + repr(sorted(kwargs.items()))
            value = cache.get(key)
            if value is None:
                value = func(*args, **kwargs)
                cache.set(key, value, ttl)
            return value
        wrapper.uncached = func
        return wrapper
    return decorator
```

```bash
docker compose exec web python /tools/cache_bench.py
```

| Показник | Значення |
|---|---|
| Запитів (6 популярних адрес × 50) | 300 |
| Без кешу, мс на запит | 10,7 |
| З кешем, мс на запит | 5,3 |
| Прискорення | ×2,0 |

Час з кешем визначають уже не запити до MongoDB, а накладні витрати HTTP і серіалізації JSON. Після лайка записи стрічки і статистики видаляються, а незалежні (категорії) лишаються.

![alt text](image-48.png)

## 4.8 Порівняльний аналіз з реляційною схемою

### Методика

Реляційна схема (`compare/schema.sql`) — 6 таблиць: `users`, `categories`, `posts`, `tags`, `post_tags`, `comments` (з `parent_id` для відповідей) з еквівалентними індексами, зокрема GIN-індексом для повнотекстового пошуку. Скрипт `compare/benchmark.py`:

1. генерує **однакові** дані для обох баз: 20 000 постів, 154 103 коментарі, 30 користувачів;
2. завантажує їх у PostgreSQL (нормалізовано) і в MongoDB (`sportblog_bench`, документи з вбудованими коментарями і тегами);
3. виконує однакові за змістом запити **з одного клієнта** (Python у контейнері `web`), 30 разів кожен, і порівнює середній час.

```bash
docker compose exec web python /compare/benchmark.py
```

```sql
-- Реляційна схема блогу (еквівалент документної моделі MongoDB) для порівняльного аналізу.
-- Створюється автоматично при першому запуску контейнера postgres.

CREATE TABLE users (
    user_id       INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username      VARCHAR(30)  UNIQUE NOT NULL,
    email         VARCHAR(100) UNIQUE NOT NULL,
    full_name     VARCHAR(80)  NOT NULL,
    password_hash CHAR(64)     NOT NULL,
    role          VARCHAR(20)  NOT NULL CHECK (role IN ('author', 'reader', 'admin')),
    created_at    TIMESTAMP    DEFAULT NOW()
);

CREATE TABLE categories (
    category_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        VARCHAR(50) UNIQUE NOT NULL,
    slug        VARCHAR(50) UNIQUE NOT NULL,
    description TEXT
);

CREATE TABLE posts (
    post_id      INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title        VARCHAR(200) NOT NULL,
    slug         VARCHAR(220) UNIQUE NOT NULL,
    content      TEXT NOT NULL,
    excerpt      TEXT,
    user_id      INT NOT NULL REFERENCES users(user_id),
    category_id  INT NOT NULL REFERENCES categories(category_id),
    status       VARCHAR(20) NOT NULL CHECK (status IN ('draft', 'published', 'archived')),
    views        INT DEFAULT 0,
    likes        INT DEFAULT 0,
    dislikes     INT DEFAULT 0,
    created_at   TIMESTAMP DEFAULT NOW(),
    published_at TIMESTAMP
);

CREATE TABLE tags (
    tag_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name   VARCHAR(50) UNIQUE NOT NULL
);

CREATE TABLE post_tags (
    post_id INT REFERENCES posts(post_id) ON DELETE CASCADE,
    tag_id  INT REFERENCES tags(tag_id),
    PRIMARY KEY (post_id, tag_id)
);

CREATE TABLE comments (
    comment_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    post_id    INT NOT NULL REFERENCES posts(post_id) ON DELETE CASCADE,
    parent_id  INT REFERENCES comments(comment_id),
    user_id    INT NOT NULL REFERENCES users(user_id),
    text       TEXT NOT NULL,
    status     VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    created_at TIMESTAMP DEFAULT NOW()
);

-- Індекси, рівноцінні індексам MongoDB
CREATE INDEX ix_posts_status_date ON posts (status, published_at DESC);
CREATE INDEX ix_posts_user_date   ON posts (user_id, published_at DESC);
CREATE INDEX ix_posts_cat_date    ON posts (category_id, published_at DESC);
CREATE INDEX ix_post_tags_tag     ON post_tags (tag_id, post_id);
CREATE INDEX ix_comments_post     ON comments (post_id);
CREATE INDEX ix_comments_status   ON comments (status) WHERE status = 'pending';
CREATE INDEX ix_posts_fts ON posts USING GIN (to_tsvector('simple', title || ' ' || content));
```

```python
"""Порівняльний аналіз: та сама блог-система в PostgreSQL (нормалізована схема schema.sql)
і в MongoDB (документна модель: коментарі й теги всередині посту).

Обидві бази заповнюються ОДНАКОВИМИ даними (детермінований генератор), а запити виконуються
з одного клієнта (Python у контейнері web), тому час включає однакові мережеві витрати.
Запуск:  docker compose exec web python /compare/benchmark.py  [кількість_постів]
"""
import os
import random
import sys
import time
from datetime import datetime, timedelta

import psycopg2
from psycopg2.extras import execute_values
from pymongo import MongoClient

N_POSTS = int(sys.argv[1]) if len(sys.argv) > 1 else 20000
RUNS = 30

mongo = MongoClient(os.environ["MONGO_URL"])["sportblog_bench"]
pg = psycopg2.connect(os.environ["PG_DSN"])
pg.autocommit = True
cur = pg.cursor()

# ------------------------------------------------------------------ генерація даних
rnd = random.Random(2026)
CATS = ["Тренування", "Харчування", "Відновлення", "Бокс", "Йога", "Кросфіт", "Плавання", "Змагання", "Новини клубу", "Здоров'я"]
TAGS = ["техніка", "початківцям", "сила", "витривалість", "раціон", "білок", "сон", "розтяжка", "травми", "бокс",
        "йога", "дихання", "кросфіт", "гирі", "басейн", "змагання", "рекорд", "новини", "серце", "суглоби"]
WORDS = ("тренування розтяжка сила витривалість харчування білок сон відновлення техніка розминка пульс серце суглоби "
         "присідання жим тяга біг плавання басейн бокс йога дихання кросфіт гирі штанга програма прогрес результат").split()
SENT = ["Почніть з невеликого навантаження і збільшуйте його поступово.", "Регулярність важливіша за інтенсивність.",
        "Слідкуйте за технікою виконання вправ.", "Сон допомагає м'язам відновлюватися.", "Пийте достатньо води.",
        "Тренер допоможе скласти програму.", "Після тренування зробіть розтяжку.", "Записуйте результати в щоденник."]
COMMENTS = ["Дякую, корисно!", "А скільки разів на тиждень?", "Спробую цього тижня.", "Чудово пояснено.", "Можна детальніше?"]
start = datetime(2025, 1, 1)

users = [(f"user{i:02d}", f"user{i:02d}@club.ua", f"Користувач {i:02d}", "a" * 64, "author" if i < 12 else "reader")
         for i in range(1, 31)]
posts, comments = [], []
for i in range(1, N_POSTS + 1):
    words = rnd.sample(WORDS, 4)
    title = " ".join(words).capitalize() + f" №{i}"
    content = " ".join(rnd.choice(SENT) for _ in range(8)) + " " + " ".join(rnd.sample(WORDS, 6))
    author = rnd.randint(1, 11)
    cat = rnd.randint(1, 10)
    tags = rnd.sample(range(1, len(TAGS) + 1), rnd.randint(2, 4))
    published = start + timedelta(minutes=37 * i)
    status = "draft" if i % 25 == 0 else "published"
    posts.append((i, title, f"post-{i}", content, content[:120], author, cat, status, rnd.randint(0, 2000),
                  rnd.randint(0, 40), rnd.randint(0, 5), published, published, tags))
    if status == "published":
        first = len(comments) + 1
        for k in range(rnd.randint(0, 16)):
            parent = first + rnd.randrange(k) if k and rnd.random() < 0.35 else None
            st = "approved" if rnd.random() < 0.85 else rnd.choice(["pending", "rejected"])
            comments.append((len(comments) + 1, i, parent, rnd.randint(1, 30), rnd.choice(COMMENTS), st,
                             published + timedelta(hours=k + 1)))
print(f"Згенеровано: {len(posts)} постів, {len(comments)} коментарів, {len(users)} користувачів")


def timed(fn):
    t0 = time.perf_counter()
    fn()
    return time.perf_counter() - t0


# ------------------------------------------------------------------ завантаження в PostgreSQL
def load_pg():
    cur.execute("TRUNCATE comments, post_tags, posts, tags, categories, users RESTART IDENTITY CASCADE")
    execute_values(cur, "INSERT INTO users (username, email, full_name, password_hash, role) VALUES %s", users)
    execute_values(cur, "INSERT INTO categories (name, slug) VALUES %s", [(c, f"cat-{i}") for i, c in enumerate(CATS, 1)])
    execute_values(cur, "INSERT INTO tags (name) VALUES %s", [(t,) for t in TAGS])
    execute_values(cur, """INSERT INTO posts (post_id, title, slug, content, excerpt, user_id, category_id, status, views,
                           likes, dislikes, created_at, published_at) OVERRIDING SYSTEM VALUE VALUES %s""",
                   [p[:13] for p in posts], page_size=2000)
    execute_values(cur, "INSERT INTO post_tags VALUES %s", [(p[0], t) for p in posts for t in p[13]], page_size=5000)
    execute_values(cur, """INSERT INTO comments (comment_id, post_id, parent_id, user_id, text, status, created_at)
                           OVERRIDING SYSTEM VALUE VALUES %s""", comments, page_size=5000)
    cur.execute("SELECT setval(pg_get_serial_sequence('comments', 'comment_id'), (SELECT max(comment_id) FROM comments))")
    cur.execute("ANALYZE")


# ------------------------------------------------------------------ завантаження в MongoDB (документи)
def load_mongo():
    mongo.client.drop_database("sportblog_bench")
    by_post = {}
    for c in comments:
        by_post.setdefault(c[1], []).append({"_id": c[0], "parent_id": c[2], "user": users[c[3] - 1][0],
                                             "text": c[4], "status": c[5], "created_at": c[6]})
    docs = []
    for p in posts:
        cs = by_post.get(p[0], [])
        u = users[p[5] - 1]
        docs.append({"_id": p[0], "title": p[1], "slug": p[2], "content": p[3], "excerpt": p[4],
                     "author": {"user_id": p[5], "username": u[0], "full_name": u[2]},
                     "category": {"_id": p[6], "name": CATS[p[6] - 1]}, "tags": [TAGS[t - 1] for t in p[13]],
                     "status": p[7], "statistics": {"views": p[8], "likes": p[9], "dislikes": p[10],
                                                    "comments_count": sum(1 for c in cs if c["status"] == "approved")},
                     "comments": cs, "created_at": p[11], "published_at": p[12]})
    for i in range(0, len(docs), 2000):
        mongo.posts.insert_many(docs[i:i + 2000], ordered=False)
    mongo.users.insert_many([{"_id": i, "username": u[0], "full_name": u[2], "role": u[4]} for i, u in enumerate(users, 1)])
    mongo.posts.create_index("slug", unique=True)
    mongo.posts.create_index([("status", 1), ("published_at", -1)])
    mongo.posts.create_index([("author.user_id", 1), ("published_at", -1)])
    mongo.posts.create_index([("tags", 1), ("published_at", -1)])
    mongo.posts.create_index([("title", "text"), ("content", "text")], default_language="none")


print("Завантаження даних...")
t_pg = timed(load_pg)
t_mongo = timed(load_mongo)

# ------------------------------------------------------------------ запити
slugs = [f"post-{rnd.randint(1, N_POSTS)}" for _ in range(RUNS)]
author_ids = [rnd.randint(1, 11) for _ in range(RUNS)]


def avg_ms(fn):
    fn(0)                                    # прогрів
    t0 = time.perf_counter()
    for i in range(RUNS):
        fn(i)
    return (time.perf_counter() - t0) / RUNS * 1000


def q(sql, args=None):
    cur.execute(sql, args)
    return cur.fetchall()


PG = {
    "Q1": lambda i: q("""
        SELECT p.post_id, p.title, p.content, u.full_name, c.name,
               (SELECT array_agg(t.name) FROM post_tags pt JOIN tags t ON t.tag_id = pt.tag_id WHERE pt.post_id = p.post_id),
               (SELECT json_agg(json_build_object('user', cu.username, 'text', cm.text, 'parent', cm.parent_id)
                                ORDER BY cm.created_at)
                  FROM comments cm JOIN users cu ON cu.user_id = cm.user_id
                 WHERE cm.post_id = p.post_id AND cm.status = 'approved')
          FROM posts p JOIN users u ON u.user_id = p.user_id JOIN categories c ON c.category_id = p.category_id
         WHERE p.slug = %s""", (slugs[i],)),
    "Q2": lambda i: q("""
        SELECT p.post_id, p.title, p.excerpt, u.full_name, c.name, p.views, p.published_at,
               (SELECT count(*) FROM comments cm WHERE cm.post_id = p.post_id AND cm.status = 'approved')
          FROM posts p JOIN users u ON u.user_id = p.user_id JOIN categories c ON c.category_id = p.category_id
         WHERE p.status = 'published' ORDER BY p.published_at DESC LIMIT 20 OFFSET 100"""),
    "Q3": lambda i: q("""
        SELECT p.post_id, p.title FROM posts p
          JOIN post_tags pt ON pt.post_id = p.post_id JOIN tags t ON t.tag_id = pt.tag_id
         WHERE t.name IN ('сон', 'розтяжка') AND p.status = 'published'
         GROUP BY p.post_id HAVING count(*) = 2 ORDER BY p.published_at DESC LIMIT 20"""),
    "Q4": lambda i: q("""
        SELECT u.full_name, count(*) AS posts, sum(p.views) FROM posts p JOIN users u ON u.user_id = p.user_id
         WHERE p.status = 'published' GROUP BY u.user_id ORDER BY posts DESC LIMIT 10"""),
    "Q5": lambda i: q("SELECT status, count(*), count(*)::numeric / (SELECT count(*) FROM posts WHERE status = 'published') "
                      "FROM comments GROUP BY status"),
    "Q6": lambda i: q("""
        SELECT post_id, title FROM posts
         WHERE to_tsvector('simple', title || ' ' || content) @@ plainto_tsquery('simple', 'розтяжка')
         ORDER BY published_at DESC LIMIT 20"""),
    "Q7": lambda i: q("SELECT post_id, title FROM posts WHERE user_id = %s AND status = 'published' "
                      "ORDER BY published_at DESC LIMIT 10", (author_ids[i],)),
}
MG = {
    "Q1": lambda i: mongo.posts.find_one({"slug": slugs[i]}),
    "Q2": lambda i: list(mongo.posts.find({"status": "published"},
                                          {"title": 1, "excerpt": 1, "author.full_name": 1, "category.name": 1,
                                           "statistics": 1, "published_at": 1})
                         .sort("published_at", -1).skip(100).limit(20)),
    "Q3": lambda i: list(mongo.posts.find({"status": "published", "tags": {"$all": ["сон", "розтяжка"]}}, {"title": 1})
                         .sort("published_at", -1).limit(20)),
    "Q4": lambda i: list(mongo.posts.aggregate([
        {"$match": {"status": "published"}},
        {"$group": {"_id": "$author.user_id", "name": {"$first": "$author.full_name"}, "posts": {"$sum": 1},
                    "views": {"$sum": "$statistics.views"}}},
        {"$sort": {"posts": -1}}, {"$limit": 10}])),
    "Q5": lambda i: list(mongo.posts.aggregate([
        {"$match": {"status": "published"}}, {"$unwind": "$comments"},
        {"$group": {"_id": "$comments.status", "n": {"$sum": 1}}}])),
    "Q6": lambda i: list(mongo.posts.find({"$text": {"$search": "розтяжка"}}, {"title": 1}).sort("published_at", -1).limit(20)),
    "Q7": lambda i: list(mongo.posts.find({"author.user_id": author_ids[i], "status": "published"}, {"title": 1})
                         .sort("published_at", -1).limit(10)),
}
NAMES = {
    "Q1": "Сторінка посту: автор, категорія, теги, коментарі",
    "Q2": "Стрічка: 6-та сторінка по 20 постів",
    "Q3": "Пости з двома тегами одночасно",
    "Q4": "Топ-10 авторів за кількістю постів",
    "Q5": "Статистика коментарів за статусами",
    "Q6": "Повнотекстовий пошук «розтяжка»",
    "Q7": "Останні пости автора",
    "W1": "Додати коментар (запис)",
    "W2": "Змінити ім'я автора (денормалізація)",
}

results = {}
for key in PG:
    results[key] = (avg_ms(PG[key]), avg_ms(MG[key]))


# ------------------------------------------------------------------ запис
def pg_comment(i):
    with pg.cursor() as c:
        c.execute("BEGIN")
        c.execute("INSERT INTO comments (post_id, user_id, text, status) VALUES (%s, 5, 'Тестовий коментар', 'pending')",
                  (int(slugs[i].split("-")[1]),))
        c.execute("COMMIT")


def mg_comment(i):
    mongo.posts.update_one({"slug": slugs[i]}, {"$push": {"comments": {"_id": 10 ** 9 + i, "user": "user05",
                           "text": "Тестовий коментар", "status": "pending", "created_at": datetime.now()}}})


results["W1"] = (avg_ms(pg_comment), avg_ms(mg_comment))
cur.execute("DELETE FROM comments WHERE text = 'Тестовий коментар'")
mongo.posts.update_many({}, {"$pull": {"comments": {"text": "Тестовий коментар"}}})

results["W2"] = (avg_ms(lambda i: cur.execute("UPDATE users SET full_name = %s WHERE user_id = 3", (f"Ім'я {i}",))),
                 avg_ms(lambda i: mongo.posts.update_many({"author.user_id": 3}, {"$set": {"author.full_name": f"Ім'я {i}"}})))
w2_docs = mongo.posts.count_documents({"author.user_id": 3})

# ------------------------------------------------------------------ обсяг
cur.execute("SELECT sum(pg_total_relation_size(c)) FROM unnest(ARRAY['users','categories','posts','tags','post_tags','comments']::regclass[]) c")
pg_size = float(cur.fetchone()[0]) / 1024 / 1024
mongo.client.admin.command("fsync")
st = mongo.command("dbStats")
mg_size = (st["storageSize"] + st["indexSize"]) / 1024 / 1024


# ------------------------------------------------------------------ вивід
def row(*cols, widths=(5, 50, 14, 14, 22)):
    return " │ ".join(str(c).ljust(w) if i < 2 else str(c).rjust(w) for i, (c, w) in enumerate(zip(cols, widths)))


print()
print(f"Дані: {len(posts)} постів, {len(comments)} коментарів; середнє з {RUNS} запусків, мс")
print(row("№", "Операція", "PostgreSQL", "MongoDB", "Результат"))
print("─" * 115)
for key, (p, m) in results.items():
    faster = f"MongoDB ×{p / m:.1f}" if m < p else f"PostgreSQL ×{m / p:.1f}"
    print(row(key, NAMES[key], f"{p:.2f}", f"{m:.2f}", faster))
print("─" * 115)
print(row("LOAD", "Завантаження всіх даних, с", f"{t_pg:.1f}", f"{t_mongo:.1f}", ""))
print(row("SIZE", "Обсяг з індексами, МБ", f"{pg_size:.1f}", f"{mg_size:.1f}",
          f"MongoDB менше ×{pg_size / mg_size:.1f}" if mg_size < pg_size else f"PostgreSQL менше ×{mg_size / pg_size:.1f}"))
print(f"\nW2: у PostgreSQL змінюється 1 рядок users, у MongoDB — {w2_docs} документів posts (ім'я автора скопійоване в кожен пост).")
```

![alt text](image-49.png)

### Результати (20 000 постів, 154 103 коментарі; середній час, мс)

| № | Операція | PostgreSQL | MongoDB | Результат |
|---|---|---|---|---|
| Q1 | Сторінка посту: автор, категорія, теги, коментарі | 1,82 | 0,92 | MongoDB ×2,0 |
| Q2 | Стрічка: 6-та сторінка по 20 постів | 2,06 | 1,85 | MongoDB ×1,1 |
| Q3 | Пости з двома тегами одночасно | 22,33 | 2,59 | MongoDB ×8,6 |
| Q4 | Топ-10 авторів за кількістю постів | 16,02 | 43,78 | PostgreSQL ×2,7 |
| Q5 | Статистика коментарів за статусами | 37,63 | 161,60 | PostgreSQL ×4,3 |
| Q6 | Повнотекстовий пошук «розтяжка» | 10,15 | 25,62 | PostgreSQL ×2,5 |
| Q7 | Останні 10 постів автора | 0,15 | 1,20 | PostgreSQL ×8,0 |
| W1 | Додати коментар | 9,94 | 12,04 | PostgreSQL ×1,2 |
| W2 | Змінити ім'я автора | 9,22 | 65,20 | PostgreSQL ×7,1 |
| LOAD | Завантаження всіх даних, с | 14,9 | 4,2 | MongoDB ×3,5 |
| SIZE | Обсяг з індексами, МБ | 57,4 | 20,2 | MongoDB менше ×2,8 |

Конкретні числа залежать від комп'ютера, але співвідношення між базами при повторних запусках зберігаються.

### Аналіз

- **Q1 — сторінка посту** — головний сценарій блогу, під який спроєктована документна схема. MongoDB читає один документ за унікальним індексом; PostgreSQL з'єднує 5 таблиць і збирає теги та коментарі підзапитами.
- **Q3 — кілька тегів** — у MongoDB це один multikey-індекс і `$all`; у реляційній моделі потрібні два JOIN через таблицю зв'язку і `GROUP BY … HAVING count(*) = 2`, тому різниця найбільша — ×8,6.
- **Q4, Q5 — аналітика по всій базі** — PostgreSQL швидший: рядки таблиці `comments` уже «плоскі», а MongoDB для статистики коментарів мусить розгорнути (`$unwind`) масиви 20 000 документів.
- **Q6 — повнотекстовий пошук** — GIN-індекс PostgreSQL ефективніший за text-індекс MongoDB на цьому обсязі.
- **Q7 — маленький запит за індексом** — обидві бази відповідають за долі мілісекунди; у MongoDB більшу частину часу займають накладні витрати драйвера і BSON, а не сам пошук.
- **W1 — запис коментаря** — практично однаково: у PostgreSQL — новий рядок, у MongoDB — `$push` у масив документа (з чеканням підтвердження набору реплік).
- **W2 — ціна денормалізації** — у реляційній базі ім'я автора змінюється в одному рядку `users`, а в MongoDB копію імені треба оновити в 1 853 постах.
- **Обсяг** — WiredTiger стискає дані й індекси, і вбудовані коментарі не потребують окремого ключа та зовнішніх ключів на кожен рядок, тому MongoDB займає в 2,8 раза менше місця і завантажує дані втричі швидше.

### Порівняльна таблиця

| Критерій | PostgreSQL | MongoDB |
|---|---|---|
| Структура | 6 таблиць, нормалізація, зв'язок багато-до-багатьох через `post_tags` | 3 основні колекції; коментарі, теги, статистика всередині посту |
| Складність запитів | JOIN і підзапити навіть для однієї сторінки посту | сторінка посту — один `find_one`; `$lookup` потрібен рідко |
| Читання «цілого об'єкта» | повільніше (Q1, Q3) | швидше — дані в одному документі |
| Аналітика по всій базі | швидше (Q4, Q5), коротші запити | повільніше через `$unwind` |
| Запис | однаково для нових даних; оновлення в одному місці (W2) | однаково для нових даних; оновлення денормалізованих копій дороге |
| Гнучкість схеми | зміни через `ALTER TABLE` і міграції | різні поля в документах; обмеження — `$jsonSchema` |
| Цілісність | FOREIGN KEY, CHECK, UNIQUE на рівні СУБД | `$jsonSchema`, унікальні індекси; посилання перевіряє застосунок |
| Транзакції | ACID для будь-яких операцій | атомарність одного документа без транзакції; багатодокументні — у наборі реплік (використано для версій і сповіщень) |
| Масштабування | переважно вертикальне, репліки для читання | репліки й вбудований шардинг |
| Обсяг даних | більший | менший (стиснення WiredTiger) |

### Висновок щодо блогу

Для блогу документна модель природна: пост з коментарями, тегами і статистикою читається й показується як одне ціле, і саме ці запити (сторінка посту, стрічка, пошук за тегами) MongoDB виконує швидше. Слабкі місця — аналітика по всіх коментарях і оновлення денормалізованих копій; їх компенсують кешування статистики (4.7) і рідкісність таких змін. Якби блог був частиною облікової системи клубу з платежами і складною звітністю, доцільніше було б тримати облік у PostgreSQL, а блог — у MongoDB.

---

# 5. Висновки

1. Схема документів спроєктована від запитів застосунку: дані, що показуються разом, вбудовані в пост, а необмежені або рідко потрібні (версії, сповіщення, денна статистика) винесені в окремі колекції; для статистики переглядів застосовано патерн Bucket.
2. Цілісність забезпечують валідатори `$jsonSchema` (зокрема для кожного вкладеного коментаря), унікальні індекси і транзакції для операцій, що змінюють кілька документів.
3. Індекси підібрано під кожен запит (ESR-порядок полів, multikey для тегів, text, 2dsphere, TTL); плани запитів підтверджують використання індексів.
4. Реалізовано всі функції рівнів 1–3: агрегації, теги, повнотекстовий пошук, рейтинг, пагінація (`$facet` і курсорна), перегляди, модерація, форма постів, версіонування, дерево коментарів, сповіщення (у т.ч. через Change Streams), геопошук, аналітика з графіками, REST API і кешування з інвалідацією.
5. Порівняння на 20 000 постів показало, що MongoDB швидша у сценаріях, під які спроєктовано документи (сторінка посту ×2, пошук за кількома тегами ×8,6), і займає менше місця, а PostgreSQL — в аналітиці по всій базі, повнотекстовому пошуку й оновленні даних, що в документній моделі продубльовані.

---

# 6. Відповіді на контрольні запитання

**1. Принципи проєктування документної схеми.**
Схему проєктують від запитів застосунку, а не від сутностей: дані, що читаються разом, зберігаються разом. Треба врахувати співвідношення читань і записів, кардинальність зв'язків (один-до-кількох — вбудовувати, один-до-дуже-багатьох — посилатися), обмеження документа 16 МБ і необмежене зростання масивів, атомарність операцій над одним документом, потрібні індекси. Для перевірки структури використовують `$jsonSchema`.

**2. Коли вбудовувати документи, а коли використовувати посилання?**
Вбудовувати — коли дані належать «батьку», читаються разом з ним, їх кількість обмежена і вони рідко змінюються незалежно (коментарі посту, статистика, адреса). Посилатися — коли сутність самостійна і використовується в багатьох місцях (користувач), коли кількість пов'язаних документів необмежена (сповіщення, історія версій) або дані часто змінюються окремо. Часто поєднують обидва: посилання + копія кількох полів для показу (`author.user_id` + `full_name`).

**3. Переваги та недоліки денормалізації.**
Переваги: менше запитів і `$lookup`, швидше читання, атомарний запис цілого агрегату, простіший код показу. Недоліки: дублювання займає місце; при зміні оригіналу треба оновити всі копії (у порівнянні — 1 853 документи замість одного рядка); можлива тимчасова неузгодженість; документи ростуть.

**4. Ефективна пагінація для великих обсягів.**
`$skip` + `$limit` простий і дає номер сторінки, але для далеких сторінок перебирає всі пропущені ключі. Для великих колекцій використовують курсорну (keyset) пагінацію: запам'ятовують значення поля сортування (і `_id` для унікальності) останнього елемента і вибирають `{published_at: {$lt: останнє}}` з тим самим сортуванням за індексом — час не залежить від номера сторінки. Загальну кількість можна повертати разом зі сторінкою через `$facet` або кешувати.

**5. Патерн «Bucket».**
Групування великої кількості дрібних подій (вимірювань, переглядів, логів) в один документ за інтервал часу або кількість: замість документа на кожен перегляд — документ «пост × місяць» з лічильниками по днях. Зменшує кількість документів і розмір індексів, прискорює агрегацію за періоди і не дає основному документу необмежено рости. У роботі використано для `post_views`.

**6. Консистентність при денормалізації.**
Оновлювати копії разом з оригіналом (`updateMany` за посиланням), а критичні зміни — у багатодокументній транзакції; копіювати лише поля, що змінюються рідко; зберігати поряд з копією id оригіналу, щоб її можна було знайти і перебудувати; використовувати Change Streams або фонові задачі для синхронізації; для лічильників — атомарні `$inc` з умовою у фільтрі.

**7. Стратегії індексування для блог-системи.**
Складені індекси «рівність → сортування → діапазон» для стрічки (`status, published_at`), сторінок автора і категорії; унікальний індекс slug; multikey-індекс тегів; text-індекс з вагами для пошуку; індекс за популярністю; 2dsphere для геопошуку; частковий або спеціальний індекс для черги модерації; TTL для тимчасових даних (прочитані сповіщення). Не створювати зайвих індексів — кожен сповільнює запис.

**8. Горизонтальне та вертикальне масштабування.**
Вертикальне — потужніший сервер (CPU, пам'ять, диски); просте, але обмежене і дороге. Горизонтальне — більше серверів: репліки розподіляють читання й дають відмовостійкість, шардинг ділить дані за ключем між серверами і масштабує і запис, і обсяг. MongoDB підтримує шардинг вбудовано; реляційні СУБД масштабують переважно вертикально і репліками.

**9. Транзакції в MongoDB та їх обмеження.**
Операція над одним документом атомарна завжди. Багатодокументні транзакції (з версії 4.0) виконуються в сесії: `session.withTransaction(...)` — усі операції застосовуються разом або скасовуються (у роботі: версія посту + знімок, коментар + сповіщення). Обмеження: потрібен набір реплік або шардований кластер; час транзакції обмежений (за замовчуванням 60 с); великі транзакції навантажують кеш WiredTiger; при конфліктах транзакцію треба повторювати; вони повільніші за операції над одним документом, тому схему проєктують так, щоб транзакції були потрібні рідко.

**10. Метрики продуктивності при порівнянні СУБД.**
Час відповіді (середній і перцентилі p95/p99) для типових запитів читання та запису, пропускна здатність (операцій за секунду), кількість переглянутих ключів і документів / рядків (план виконання), обсяг даних та індексів на диску, використання пам'яті й CPU, час завантаження даних, вартість оновлення денормалізованих даних, поведінка під навантаженням і при зростанні обсягу. Порівнювати треба на однакових даних і однакових за змістом запитах з одного клієнта.

---

# Додаток: структура проєкту

```
lab07-blog/
├── docker-compose.yml        # mongo (rs0), seed, web, postgres
├── lab07/                    # кроки в mongosh: 01_schema … 12_geo, seed.sh
│   └── lib/                  # init_replica.js, common.js, data.js, post_versions.js
├── web_app/                  # Flask: app.py (сторінки), api.py (REST), blog.py (MongoDB), cache.py, charts.py
│   ├── templates/            # Jinja-шаблони сторінок
│   └── static/               # app.js, style.css
├── compare/                  # schema.sql (PostgreSQL), benchmark.py
├── tools/                    # api_demo.py, cache_bench.py, build_report.py
├── scripts/                  # run_all.sh / run_all.ps1
└── docs/                     # report.md, screenshots/
```
