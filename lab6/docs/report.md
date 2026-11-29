# Звіт з лабораторної роботи №6

## Робота з СУБД MongoDB та реалізація операцій

**ПІБ студента:** Остаповець Данило Олександрович

**Предметна область:** Система управління спортивним клубом

**Рівень виконання:** Рівень 3

---

# Мета роботи

Освоїти принципи роботи з NoSQL документо-орієнтованою базою даних MongoDB, навчитися виконувати операції створення, читання, оновлення та видалення документів, опанувати механізми запитів, агрегацій та індексування, розвинути розуміння відмінностей між реляційним та документним підходами до зберігання даних на прикладі бази даних спортивного клубу з лабораторних №4–5.

---

# 1. Середовище

Використано **MongoDB 8.0** у Docker (образ `mongo:8.0`), оболонку **mongosh** (входить до образу), **MongoDB Compass** для перегляду даних та **MongoDB Database Tools** (`mongodump`, `mongorestore`, `mongoexport` — також є в образі). Для порівняльного аналізу піднято **PostgreSQL 17** зі схемою таблиць з лабораторної №4.

Одразу розгорнуто **набір реплік** `rs0` з трьох вузлів — він потрібен для завдання з реплікації (рівень 3) і для багатодокументних транзакцій, на яких побудовано версіонування.

```yaml
# Лабораторна робота №6 — MongoDB для системи управління спортивним клубом.
#   mongo1, mongo2, mongo3 — набір реплік rs0 (рівень 3, реплікація)
#   mongo-init             — одноразовий контейнер, що ініціалізує rs0
#   postgres               — БД sportsclub з лаби 4 для порівняльного аналізу
# Запуск:  docker compose up -d

x-mongo-node: &mongo-node
  image: mongo:8.0
  # ttlMonitorSleepSecs=10 — TTL-монітор перевіряє застарілі документи кожні 10 с (за замовчуванням 60 с),
  # щоб демонстрація TTL-індексу не тривала довго
  command: ["mongod", "--replSet", "rs0", "--bind_ip_all", "--setParameter", "ttlMonitorSleepSecs=10"]
  environment:
    TZ: Europe/Kyiv
  restart: unless-stopped
  networks:
    - sportsclub_network

services:
  mongo1:
    <<: *mongo-node
    container_name: sportsclub_mongo1
    hostname: mongo1
    ports:
      - "27017:27017"            # сюди підключаються mongosh і Compass
    volumes:
      - mongo1_data:/data/db
      - ./lab06:/lab06:ro,z        # скрипти лабораторної
      - ./compare:/compare:ro,z    # скрипти порівняння з PostgreSQL
      - ./backups:/backups:z       # резервні копії mongodump
      - ./results:/results:z       # результати порівняльного аналізу

  mongo2:
    <<: *mongo-node
    container_name: sportsclub_mongo2
    hostname: mongo2
    ports:
      - "27018:27017"
    volumes:
      - mongo2_data:/data/db
      - ./lab06:/lab06:ro,z        # скрипти демонстрації реплікації

  mongo3:
    <<: *mongo-node
    container_name: sportsclub_mongo3
    hostname: mongo3
    ports:
      - "27019:27017"
    volumes:
      - mongo3_data:/data/db
      - ./lab06:/lab06:ro,z        # скрипти демонстрації реплікації

  mongo-init:
    image: mongo:8.0
    container_name: sportsclub_mongo_init
    depends_on:
      - mongo1
      - mongo2
      - mongo3
    volumes:
      - ./replica:/replica:ro,z
    command: ["mongosh", "--host", "mongo1", "--quiet", "--file", "/replica/init_replica.js"]
    restart: "no"
    networks:
      - sportsclub_network

  postgres:
    image: postgres:17-alpine
    container_name: sportsclub_pg6
    environment:
      POSTGRES_DB: sportsclub
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: password   # навчальний пароль
      TZ: Europe/Kyiv
    ports:
      - "5433:5432"                 # 5433, щоб не конфліктувати з БД лаби 4/5 на 5432
    volumes:
      - pg6_data:/var/lib/postgresql/data
      - ./postgres:/docker-entrypoint-initdb.d:ro,z   # схема таблиць з лаби 4
      - ./compare:/compare:ro,z
      - ./results:/results:z
    restart: unless-stopped
    networks:
      - sportsclub_network

volumes:
  mongo1_data:
  mongo2_data:
  mongo3_data:
  pg6_data:

networks:
  sportsclub_network:
    driver: bridge
```

Набір реплік ініціалізує одноразовий контейнер `mongo-init` скриптом `replica/init_replica.js`: він чекає, поки всі три `mongod` стануть доступні, викликає `rs.initiate()` (якщо набір ще не створено) і дочікується вибору первинного вузла. Вузол `mongo1` має пріоритет 2, тому за нормальної роботи саме він є PRIMARY.

```javascript
// Ініціалізація набору реплік rs0 з трьох вузлів.
// Виконується контейнером mongo-init після старту mongo1..mongo3.
// Повторний запуск безпечний: якщо набір уже створено, нічого не змінюється.

function waitFor(check, what, seconds) {
  for (let i = 0; i < seconds; i++) {
    try { if (check()) return true; } catch (e) { /* вузол ще не готовий */ }
    sleep(1000);
  }
  throw new Error("Не дочекались: " + what);
}

// 1. Чекаємо, поки всі три mongod почнуть приймати з'єднання
["mongo1", "mongo2", "mongo3"].forEach(h => {
  waitFor(() => new Mongo(h + ":27017").getDB("admin").runCommand({ ping: 1 }).ok === 1,
          "вузол " + h, 60);
  print("Вузол " + h + " доступний");
});

// 2. Створюємо набір реплік, якщо його ще немає
let initialized = true;
try {
  rs.status();
} catch (e) {
  if (e.codeName !== "NotYetInitialized") throw e;
  initialized = false;
}

if (!initialized) {
  const res = rs.initiate({
    _id: "rs0",
    members: [
      { _id: 0, host: "mongo1:27017", priority: 2 },  // бажаний первинний вузол
      { _id: 1, host: "mongo2:27017", priority: 1 },
      { _id: 2, host: "mongo3:27017", priority: 1 }
    ]
  });
  print("rs.initiate(): ok = " + res.ok);
} else {
  print("Набір реплік rs0 уже ініціалізовано");
}

// 3. Чекаємо вибору первинного вузла
// (mongo1 має найвищий пріоритет, тому після перезапуску він повертає собі роль PRIMARY)
waitFor(() => rs.status().members.some(m => m.name === "mongo1:27017" && m.stateStr === "PRIMARY"), "PRIMARY на mongo1", 90);
rs.status().members.forEach(m => print(m.name + "  " + m.stateStr));
```

```bash
docker compose up -d                       # 3 вузли MongoDB + PostgreSQL
docker logs sportsclub_mongo_init          # mongo1 PRIMARY, mongo2/mongo3 SECONDARY
docker exec -it sportsclub_mongo1 mongosh sportsclub    # інтерактивна консоль
```

Кожен крок лабораторної — окремий скрипт у папці `lab06/`, який виконується командою

```bash
docker exec sportsclub_mongo1 mongosh sportsclub --quiet --file /lab06/<файл>.js
```

Усі скрипти підключають `lib/common.js` з функціями для читабельного виводу (`title`, `step`, таблиці `tbl` через `console.table`, `planStats` — короткий підсумок `explain()`, `avgMs` — середній час запиту).

**MongoDB Compass:** рядок підключення `mongodb://localhost:27017/?directConnection=true`.

![alt text](image.png)
![alt text](image-4.png)

---

# 2. Рівень 1

## 2.1 Створення бази даних і колекцій

Предметна область та сама, що в лабораторних №4–5, але структура адаптована під документну модель. Замість семи таблиць — три основні колекції:

| Колекція | Аналог у PostgreSQL (лаба 4) | Що вкладено в документ |
|---|---|---|
| `members` | `members` + `member_memberships` | контакти (`contact`), адреса з координатами (`address.location`), масив цілей `goals`, масив абонементів `memberships` |
| `trainers` | `trainers` | масиви `specializations`, `certificates` (вкладені документи), `schedule` (розклад) |
| `sessions` | `training_sessions` + `attendance` | зал (`hall`), масив id учасників `participants`, масив тегів `tags` |

Допоміжна колекція `branches` (філії клубу з координатами) потрібна для геопросторових запитів рівня 3.

```javascript
// Крок 3. Створення бази даних sportsclub і колекцій
// Запуск: docker compose exec -T mongo1 mongosh sportsclub --quiet --file /lab06/01_create_collections.js
load("/lab06/lib/common.js");

title("Крок 3. Створення бази даних sportsclub та колекцій");

// Скрипт можна запускати повторно: база створюється з нуля
db.dropDatabase();
print("База даних: " + db.getName());

// Основні колекції (аналоги таблиць members, trainers, training_sessions з лаби 4)
db.createCollection("members");    // учасники клубу з вкладеними абонементами
db.createCollection("trainers");   // тренери з масивами спеціалізацій, сертифікатів, розкладу
db.createCollection("sessions");   // тренування з масивом учасників

// Допоміжна колекція для геопросторових запитів (рівень 3)
db.createCollection("branches");   // філії клубу з координатами

step("Список колекцій");
tbl(db.getCollectionInfos().map(c => ({ name: c.name, type: c.type })));
```

![alt text](image-1.png)

## 2.2 Заповнення колекцій (по 10 документів)

Документи навмисно мають різну структуру: у когось є `emergency_contact`, `medical_notes`, `student_card` або `telegram`, у Назара Климчука немає email і абонементів, у тренера Ткачука є вкладений документ `social`. У реляційній БД це вимагало б окремих таблиць або стовпців з `NULL`, а в MongoDB документ просто містить лише ті поля, які йому потрібні. Фрагмент скрипту (повністю — `lab06/02_insert_data.js`):

```javascript
// Крок 4. Заповнення колекцій: по 10 документів у members, trainers, sessions (+ 3 філії)
// Документи мають різну структуру: вкладені документи, масиви, масиви вкладених документів,
// необов'язкові поля, яких немає в інших документах колекції.
load("/lab06/lib/common.js");

title("Крок 4. Заповнення колекцій даними");

// ---------------------------------------------------------------- філії
db.branches.insertMany([
  { _id: "B1", name: "Центральний", address: "вул. Лесі Українки, 30",
    location: { type: "Point", coordinates: [25.3254, 50.7472] },
    halls: ["Тренажерний", "Зал групових програм", "Ринг"], open: "07:00", close: "22:00" },
  { _id: "B2", name: "Східний", address: "просп. Соборності, 11",
    location: { type: "Point", coordinates: [25.3552, 50.7536] },
    halls: ["Тренажерний", "Зал йоги"], open: "08:00", close: "21:00" },
  { _id: "B3", name: "Вокзальний", address: "вул. Конякіна, 5",
    location: { type: "Point", coordinates: [25.3010, 50.7612] },
    halls: ["Тренажерний", "Кросфіт-зона", "Басейн"], open: "06:30", close: "23:00", pool: { length_m: 25, lanes: 4 } }
]);

// ---------------------------------------------------------------- учасники
// memberships — масив вкладених документів (у реляційній БД це окрема таблиця member_memberships)
db.members.insertMany([
  { _id: 1, first_name: "Іван", last_name: "Петренко", birth_date: ISODate("2000-01-11"), gender: "ч",
    contact: { phone: "0501111111", email: "ivan@gmail.com" },
    address: { city: "Луцьк", street: "вул. Винниченка, 14", location: { type: "Point", coordinates: [25.3301, 50.7449] } },
    registration_date: ISODate("2025-12-20"), home_branch: "B1", goals: ["схуднення", "витривалість"],
    memberships: [
      { plan: "Місячний", price: 800, start: ISODate("2026-01-01"), end: ISODate("2026-02-01"), status: "завершений" },
      { plan: "Річний", price: 7200, start: ISODate("2026-02-01"), end: ISODate("2027-02-01"), status: "активний" }
    ], visits_count: 64 },
```

```javascript
  // ... ще 9 учасників, 10 тренерів і 10 тренувань — див. lab06/02_insert_data.js
```

![alt text](image-2.png)
![alt text](image-3.png)

## 2.3 Базові CRUD-операції

### Вставка одного та багатьох документів

`insertOne` додає учасника з вкладеним абонементом, `insertMany` — два тренування за один запит. У третьому прикладі `insertMany` з `ordered: false` містить дублікат `_id`: MongoDB відхиляє лише цей документ і вставляє решту.

```javascript
// Крок 5.1. CRUD — Create: вставка одного та багатьох документів
load("/lab06/lib/common.js");

title("Крок 5.1. Вставка документів (insertOne, insertMany)");

step("insertOne — новий учасник з вкладеним абонементом");
let r = db.members.insertOne({
  _id: 11, first_name: "Софія", last_name: "Ткачук", birth_date: ISODate("2004-02-09"), gender: "ж",
  contact: { phone: "0631112233", email: "sofia.t@gmail.com" },
  address: { city: "Луцьк", street: "вул. Чорновола, 8", location: { type: "Point", coordinates: [25.3340, 50.7460] } },
  registration_date: new Date(), home_branch: "B1", goals: ["танці", "гнучкість"],
  memberships: [{ plan: "Місячний", price: 800, start: ISODate("2026-11-29"), end: ISODate("2026-12-29"), status: "активний" }],
  visits_count: 0
});
res(r);

step("insertMany — два нових тренування одним запитом");
r = db.sessions.insertMany([
  { _id: 11, title: "Вечірній бокс для початківців", type: "групове", level: "початковий",
    trainer_id: 2, branch: "B1", hall: { name: "Ринг", floor: 1 },
    date: ISODate("2026-12-05"), start: "19:30", end: "20:30", max_participants: 12, price: 100,
    participants: [11], tags: ["бокс"], description: "Базова стійка, прямі удари і робота ніг для новачків." },
  { _id: 12, title: "Йога вихідного дня", type: "групове", level: "початковий",
    trainer_id: 8, branch: "B2", hall: { name: "Зал йоги", floor: 1 },
    date: ISODate("2026-12-06"), start: "09:00", end: "10:00", max_participants: 12, price: 0,
    participants: [], tags: ["йога"], description: "Плавна йога і розтяжка для гарного початку суботи." }
]);
res(r);

step("insertMany з ordered:false — дублікат _id не зупиняє вставку інших документів");
try {
  db.trainers.insertMany([
    { _id: 3, first_name: "Дублікат", last_name: "Тренера" },           // _id: 3 вже існує
    { _id: 11, first_name: "Наталія", last_name: "Онищук", specializations: ["Аквааеробіка", "Плавання"],
      phone: "0682223344", salary: 23500, experience_years: 5, branch: "B3", rating: 4.5,
      certificates: [{ name: "Aqua Fitness", year: 2021 }], schedule: [{ day: "Ср", from: "09:00", to: "13:00" }],
      bio: "Аквааеробіка і навчання плаванню дорослих у басейні." }
  ], { ordered: false });
} catch (e) {
  print("Помилка: " + e.writeErrors.map(w => w.errmsg).join("; "));
  print("Вставлено документів: " + e.result.insertedCount);
}

step("Результат");
tbl(["members", "trainers", "sessions"].map(c => ({ collection: c, documents: db[c].countDocuments() })));
```

![alt text](image-5.png)

### Пошук документів з різними умовами

Рівність (у т.ч. у вкладеному полі `contact.phone`), порівняння (`$gte`, `$lt`, `$gt` для чисел і дат), логічні оператори (`$or`, `$and`, `$ne`, `$not`), пошук у масиві, `$exists`, проєкція, сортування, `skip`/`limit`.

```javascript
// Крок 5.2. CRUD — Read: пошук з умовами рівності, порівняння та логічними операторами
load("/lab06/lib/common.js");

title("Крок 5.2. Пошук документів (find)");

step("1. Рівність: учасники філії B1");
tbl(db.members.find({ home_branch: "B1" }, { first_name: 1, last_name: 1, home_branch: 1 }));

step("2. Рівність у вкладеному документі: учасник за номером телефону");
tbl(db.members.find({ "contact.phone": "0503333333" }, { first_name: 1, last_name: 1, "contact.phone": 1 }),
    ["_id", "first_name", "last_name", "contact.phone"]);

step("3. Порівняння ($gte, $lt): тренери із зарплатою від 25 000 до 30 000 грн");
tbl(db.trainers.find({ salary: { $gte: 25000, $lt: 30000 } }, { last_name: 1, salary: 1 }).sort({ salary: -1 }));

step("4. Порівняння дат ($gt): учасники, зареєстровані після 01.04.2026");
tbl(db.members.find({ registration_date: { $gt: ISODate("2026-04-01") } },
                    { first_name: 1, last_name: 1, registration_date: 1 }).sort({ registration_date: 1 }));

step("5. Логічний $or: тренування просунутого рівня АБО платні понад 300 грн");
tbl(db.sessions.find({ $or: [{ level: "просунутий" }, { price: { $gt: 300 } }] },
                     { title: 1, level: 1, price: 1 }));

step("6. Логічний $and + $ne: жінки, що не з філії B2");
tbl(db.members.find({ $and: [{ gender: "ж" }, { home_branch: { $ne: "B2" } }] },
                    { first_name: 1, last_name: 1, home_branch: 1 }));

step("7. $not: тренери з рейтингом НЕ вище 4.5");
tbl(db.trainers.find({ rating: { $not: { $gt: 4.5 } } }, { last_name: 1, rating: 1 }));

step("8. Пошук у масиві: учасники, серед цілей яких є «гнучкість»");
tbl(db.members.find({ goals: "гнучкість" }, { first_name: 1, last_name: 1, goals: 1 }));

step("9. $exists: учасники без email");
tbl(db.members.find({ "contact.email": { $exists: false } }, { first_name: 1, last_name: 1, contact: 1 }));

step("10. Проєкція, сортування, skip/limit: 3 найдорожчі тренування (пропустивши перше)");
tbl(db.sessions.find({}, { _id: 0, title: 1, price: 1 }).sort({ price: -1 }).skip(1).limit(3));

step("11. findOne + countDocuments");
printjson(db.trainers.findOne({ last_name: "Шпак" }, { _id: 0, first_name: 1, last_name: 1, specializations: 1 }));
print("Активних абонементів: " + db.members.countDocuments({ "memberships.status": "активний" }));
```

![alt text](image-6.png)
![alt text](image-7.png)
![alt text](image-8.png)

### Оновлення полів документів

`$set` у вкладеному документі, оновлення через конвеєр агрегації (`$multiply` + `$round` — підвищення зарплати на 10 %), `$inc` і `$currentDate`, робота з масивами (`$push`, `$addToSet`, `$pull`), позиційний оператор `$` для зміни конкретного елемента масиву абонементів, `$unset`, `upsert` і повна заміна документа `replaceOne`.

```javascript
// Крок 5.3. CRUD — Update: оновлення полів документів
load("/lab06/lib/common.js");

title("Крок 5.3. Оновлення документів");

step("1. updateOne + $set: новий email і телефон учасника 2 (вкладений документ contact)");
res(db.members.updateOne({ _id: 2 }, { $set: { "contact.email": "oleg.savchuk@ukr.net", "contact.phone": "0502222200" } }));
tbl(db.members.find({ _id: 2 }, { last_name: 1, contact: 1 }), ["_id", "last_name", "contact.phone", "contact.email"]);

step("2. updateMany з конвеєром оновлення ($multiply + $round): підвищення зарплати на 10 % тренерам зі стажем від 10 років");
tbl(db.trainers.find({ experience_years: { $gte: 10 } }, { last_name: 1, experience_years: 1, salary: 1 }));
res(db.trainers.updateMany({ experience_years: { $gte: 10 } }, [{ $set: { salary: { $round: [{ $multiply: ["$salary", 1.1] }, 0] } } }]));
tbl(db.trainers.find({ experience_years: { $gte: 10 } }, { last_name: 1, experience_years: 1, salary: 1 }));

step("3. $inc + $currentDate: учасник 10 відвідав тренування");
res(db.members.updateOne({ _id: 10 }, { $inc: { visits_count: 1 }, $currentDate: { last_visit: true } }));
tbl(db.members.find({ _id: 10 }, { last_name: 1, visits_count: 1, last_visit: 1 }));

step("4. $push: запис учасника 9 на тренування 6; $addToSet не створює дубліката");
db.sessions.updateOne({ _id: 6 }, { $push: { participants: 9 } });
db.sessions.updateOne({ _id: 6 }, { $addToSet: { participants: 9 } });
tbl(db.sessions.find({ _id: 6 }, { title: 1, participants: 1 }));

step("5. Позиційний оператор $: продовження активного абонемента учасника 2 на місяць");
res(db.members.updateOne(
  { _id: 2, "memberships.status": "активний" },
  { $set: { "memberships.$.end": ISODate("2027-01-01"), "memberships.$.extended": true } }));
printjson(db.members.findOne({ _id: 2 }, { _id: 0, memberships: 1 }));

step("6. $pull + $unset: видалення сертифіката та поля social у тренера 10");
db.trainers.updateOne({ _id: 10 }, { $pull: { certificates: { name: "Personal Trainer" } }, $unset: { social: "" } });
printjson(db.trainers.findOne({ _id: 10 }, { _id: 0, last_name: 1, certificates: 1, social: 1 }));

step("7. upsert: оновлення або створення філії B4");
res(db.branches.updateOne(
  { _id: "B4" },
  { $set: { name: "Північний", address: "вул. Карпенка-Карого, 7", location: { type: "Point", coordinates: [25.3330, 50.7700] },
            halls: ["Тренажерний"], open: "08:00", close: "22:00" } },
  { upsert: true }));

step("8. replaceOne: повна заміна документа тренування 12 (поля, яких немає в новому документі, зникають)");
res(db.sessions.replaceOne({ _id: 12 }, {
  title: "Йога вихідного дня (оновлено)", type: "групове", level: "початковий", trainer_id: 3, branch: "B2",
  hall: { name: "Зал йоги", floor: 1 }, date: ISODate("2026-12-06"), start: "10:00", end: "11:00",
  max_participants: 14, price: 0, participants: [3], tags: ["йога"], description: "Йога і дихальні практики для всіх рівнів."
}));
tbl(db.sessions.find({ _id: 12 }, { title: 1, trainer_id: 1, start: 1, max_participants: 1 }));
```

![alt text](image-9.png)
![alt text](image-10.png)

### Видалення документів за умовами

Щоб не зіпсувати дані для наступних кроків, скрипт спершу додає тимчасові документи, а потім видаляє їх `deleteOne`, `deleteMany` за умовою та `findOneAndDelete`, який повертає видалений документ.

```javascript
// Крок 5.4. CRUD — Delete: видалення документів за умовами
load("/lab06/lib/common.js");

title("Крок 5.4. Видалення документів");

// Тимчасові документи, щоб не зіпсувати основні дані для наступних кроків
db.sessions.insertMany([
  { _id: 901, title: "Скасоване тренування А", trainer_id: 6, date: ISODate("2026-10-01"), status: "скасовано", participants: [] },
  { _id: 902, title: "Скасоване тренування Б", trainer_id: 6, date: ISODate("2026-10-08"), status: "скасовано", participants: [] },
  { _id: 903, title: "Тестове тренування", trainer_id: 1, date: ISODate("2026-10-15"), status: "тест", participants: [] }
]);
db.members.insertOne({ _id: 999, first_name: "Тест", last_name: "Видалення", contact: { phone: "0000000000" }, goals: [], memberships: [] });

step("Тренування до видалення");
tbl(db.sessions.find({ _id: { $gte: 900 } }, { title: 1, status: 1 }));

step("1. deleteOne за _id");
res(db.sessions.deleteOne({ _id: 903 }));

step("2. deleteMany за умовою: усі скасовані тренування");
res(db.sessions.deleteMany({ status: "скасовано" }));

step("3. findOneAndDelete — видаляє і повертає видалений документ");
printjson(db.members.findOneAndDelete({ last_name: "Видалення" }, { projection: { first_name: 1, last_name: 1 } }));

step("4. deleteMany без збігів нічого не видаляє");
res(db.sessions.deleteMany({ date: { $lt: ISODate("2020-01-01") } }));

step("Після видалення");
print("Тимчасових тренувань залишилось: " + db.sessions.countDocuments({ _id: { $gte: 900 } }));
tbl(["members", "trainers", "sessions"].map(c => ({ collection: c, documents: db[c].countDocuments() })));
```

![alt text](image-11.png)

## 2.4 Три різні індекси

На 10 документах MongoDB будь-який запит виконує повним скануванням миттєво, тому для оцінки індексів згенеровано колекцію `visits` — **300 000 відвідувань** (учасник, тренер, філія, тип заняття, дата, тривалість, калорії). Генератор псевдовипадкових чисел детермінований, тож при кожному запуску дані однакові.

```javascript
// Підготовка до кроку 6–7: колекція visits з 300 000 відвідувань для заміру продуктивності.
// На 10 документах MongoDB завжди сканує всю колекцію швидко, тому різниця від індексів не видна.
// Дані генеруються детермінованим генератором — при кожному запуску однакові.
load("/lab06/lib/common.js");

title("Генерація 300 000 відвідувань (колекція visits)");

const TOTAL = 300000, BATCH = 10000;
const rnd = makeRandom(2026);
const types = ["Тренажерний зал", "Бокс", "Йога", "Пілатес", "Кросфіт", "Кардіо", "TRX", "Стретчинг", "Пауерліфтинг", "Басейн"];
const branches = ["B1", "B2", "B3"];
const from = ISODate("2025-01-01").getTime(), days = 697;   // до 28.11.2026

db.visits.drop();
const t0 = Date.now();
for (let i = 0; i < TOTAL; i += BATCH) {
  const docs = [];
  for (let j = 0; j < BATCH; j++) {
    const typeIdx = Math.floor(rnd() * types.length);
    const day = Math.floor(rnd() * days);
    const hour = 7 + Math.floor(rnd() * 15);
    const duration = 30 + Math.floor(rnd() * 91);
    docs.push({
      member_id: 1 + Math.floor(rnd() * 50000),
      trainer_id: 1 + (typeIdx % 10),
      branch: branches[Math.floor(rnd() * 3)],
      session_type: types[typeIdx],
      visit_date: new Date(from + day * 86400000 + hour * 3600000),
      duration_min: duration,
      calories: Math.round(duration * (5 + rnd() * 7)),
      paid: rnd() < 0.3
    });
  }
  db.visits.insertMany(docs, { ordered: false });
}
print("Вставлено: " + db.visits.countDocuments() + " документів за " + ((Date.now() - t0) / 1000).toFixed(1) + " с");

step("Приклад документа");
printjson(db.visits.findOne({}, { _id: 0 }));

step("Розмір колекції");
const mb = b => +(b / 1024 / 1024).toFixed(1);
tbl([{ documents: db.visits.countDocuments(), "дані, МБ": mb(db.visits.dataSize()),
       "на диску (зі стисненням), МБ": mb(db.visits.storageSize()), "індекси, МБ": mb(db.visits.totalIndexSize()) }]);
```

![alt text](image-12.png)

Створено індекси різних типів:

1. **простий** `{ member_id: 1 }` — пошук відвідувань конкретного учасника;
2. **за спаданням** `{ visit_date: -1 }` — діапазони дат і сортування «спочатку нові»;
3. **унікальний** на вкладеному полі `{ "contact.phone": 1 }` — телефон учасника не може повторюватися (спроба вставити дублікат завершується помилкою E11000);
4. додатково — **multikey** `{ specializations: 1 }`: індекс по масиву, кожен елемент масиву стає окремим ключем.

```javascript
// Крок 6. Три різні індекси для оптимізації пошуку
load("/lab06/lib/common.js");

title("Крок 6. Створення індексів");

step("1. Простий індекс (single field) — пошук відвідувань учасника");
print(db.visits.createIndex({ member_id: 1 }, { name: "idx_visits_member" }));

step("2. Індекс за спаданням дати — діапазони дат і сортування «спочатку нові»");
print(db.visits.createIndex({ visit_date: -1 }, { name: "idx_visits_date_desc" }));

step("3. Унікальний індекс на вкладеному полі — телефон учасника не може повторюватися");
print(db.members.createIndex({ "contact.phone": 1 }, { name: "uq_members_phone", unique: true }));
try {
  db.members.insertOne({ _id: 50, first_name: "Дубль", last_name: "Телефону", contact: { phone: "0501111111" } });
} catch (e) {
  print("Очікувана помилка: " + e.message);
}

step("4. Додатково: multikey-індекс на масиві спеціалізацій тренерів");
print(db.trainers.createIndex({ specializations: 1 }, { name: "idx_trainers_spec" }));

step("Індекси колекцій visits, members, trainers");
const rows = [];
["visits", "members", "trainers"].forEach(c =>
  db[c].getIndexes().forEach(ix => rows.push({ collection: c, name: ix.name, key: JSON.stringify(ix.key),
                                               unique: ix.unique ? "так" : "", multikey: "" })));
const mk = db.trainers.find({ specializations: "Йога" }).explain().queryPlanner.winningPlan;
rows.filter(r => r.name === "idx_trainers_spec").forEach(r => r.multikey = (mk.inputStage || mk.queryPlan.inputStage).isMultiKey ? "так" : "");
tbl(rows);

step("Перевірка: запити використовують індекси (IXSCAN)");
tbl([
  Object.assign({ query: "visits {member_id: 777}" }, planStats(db.visits.find({ member_id: 777 }).explain("executionStats"))),
  Object.assign({ query: "visits останні 10" }, planStats(db.visits.find().sort({ visit_date: -1 }).limit(10).explain("executionStats"))),
  Object.assign({ query: "members {contact.phone}" }, planStats(db.members.find({ "contact.phone": "0505555555" }).explain("executionStats"))),
  Object.assign({ query: "trainers {spec: Йога}" }, planStats(db.trainers.find({ specializations: "Йога" }).explain("executionStats")))
]);
```

![alt text](image-13.png)

## 2.5 Порівняння швидкості запитів з індексами і без них

Скрипт видаляє індекси `visits`, вимірює три запити (план, кількість переглянутих документів, середній час з 10 виконань), створює індекси знову і повторює замір.

```javascript
// Крок 7. Порівняння швидкості виконання запитів з індексами та без них (колекція visits, 300 000 док.)
load("/lab06/lib/common.js");

title("Крок 7. Продуктивність запитів: без індексів vs з індексами");

const queries = [
  { name: "Q1 відвідування учасника 777",
    run: () => db.visits.find({ member_id: 777 }) },
  { name: "Q2 відвідування за 1–7 жовтня 2026",
    run: () => db.visits.find({ visit_date: { $gte: ISODate("2026-10-01"), $lt: ISODate("2026-10-08") } }) },
  { name: "Q3 20 останніх відвідувань",
    run: () => db.visits.find().sort({ visit_date: -1 }).limit(20) }
];

function measure(label) {
  return queries.map(q => {
    const st = planStats(q.run().explain("executionStats"));
    return { query: q.name, mode: label, plan: st.plan, returned: st.returned,
             docsExamined: st.docsExamined, keysExamined: st.keysExamined,
             "avg ms": avgMs(() => q.run().toArray(), 10) };
  });
}

step("1. Без індексів (видаляємо індекси кроку 6)");
db.visits.dropIndexes();   // залишається лише обов'язковий _id_
print("Індекси visits: " + db.visits.getIndexes().map(i => i.name).join(", "));
const before = measure("без індексу");
tbl(before);

step("2. З індексами");
db.visits.createIndex({ member_id: 1 }, { name: "idx_visits_member" });
db.visits.createIndex({ visit_date: -1 }, { name: "idx_visits_date_desc" });
print("Індекси visits: " + db.visits.getIndexes().map(i => i.name).join(", "));
const after = measure("з індексом");
tbl(after);

step("3. Підсумок");
tbl(before.map((b, i) => ({
  query: b.query,
  "без індексу, мс": b["avg ms"],
  "з індексом, мс": after[i]["avg ms"],
  "прискорення": "×" + (b["avg ms"] / Math.max(after[i]["avg ms"], 0.01)).toFixed(0),
  "переглянуто документів": b.docsExamined + " → " + after[i].docsExamined
})));
```

![alt text](image-14.png)

Результати (300 000 документів):

| Запит | План без індексу | План з індексом | Переглянуто документів | Без індексу, мс | З індексом, мс | Прискорення |
|---|---|---|---|---|---|---|
| Q1 відвідування учасника 777 | COLLSCAN | IXSCAN `idx_visits_member` | 300 000 → 5 | 67.2 | 0.5 | ×134 |
| Q2 відвідування за 1–7 жовтня | COLLSCAN | IXSCAN `idx_visits_date_desc` | 300 000 → 3 022 | 112.4 | 13.0 | ×9 |
| Q3 20 останніх відвідувань | SORT ← COLLSCAN | LIMIT ← IXSCAN | 300 000 → 20 | 56.8 | 0.5 | ×114 |

Без індексу MongoDB читає всі 300 000 документів (COLLSCAN), а для Q3 ще й сортує їх у пам'яті. З індексом читаються лише потрібні документи. Найменший виграш у Q2 — запит повертає 3 022 документи, і більшу частину часу займає вже не пошук, а передавання результату.

---

# 3. Рівень 2

## 3.1 Складні запити з `$and`, `$or`, `$in`, `$regex`

Комбінації логічних операторів, `$in`/`$nin`, регулярні вирази (зокрема в кирилиці та у вкладеному полі email), а також `$elemMatch` (обидві умови мають виконуватися для одного елемента масиву абонементів), `$all`, `$size` і `$expr` (порівняння полів документа між собою: кількість вільних місць = `max_participants − size(participants)`).

```javascript
// Рівень 2, крок 8. Складні запити з $and, $or, $in, $regex (та $nin, $elemMatch, $all, $size)
load("/lab06/lib/common.js");

title("Крок 8. Складні запити");

step("1. $and + $or: учасники філій B1/B3, які мають АБО VIP-абонемент, АБО понад 50 відвідувань");
tbl(db.members.find({
  $and: [
    { home_branch: { $in: ["B1", "B3"] } },
    { $or: [{ "memberships.plan": { $regex: /^VIP/ } }, { visits_count: { $gt: 50 } }] }
  ]
}, { first_name: 1, last_name: 1, home_branch: 1, visits_count: 1, "memberships.plan": 1 }),
["_id", "first_name", "last_name", "home_branch", "visits_count", "memberships.plan"]);

step("2. $in та $nin: тренери-єдиноборці або силовики, крім філії B3");
tbl(db.trainers.find({
  specializations: { $in: ["Бокс", "Кікбоксинг", "Пауерліфтинг", "Важка атлетика"] },
  branch: { $nin: ["B3"] }
}, { last_name: 1, specializations: 1, branch: 1 }));

step("3. $regex: прізвища на «-ук» / «-юк» (без урахування регістру)");
tbl(db.members.find({ last_name: { $regex: "[ую]к$", $options: "i" } }, { first_name: 1, last_name: 1 }).sort({ last_name: 1 }));

step("4. $regex у вкладеному полі: email на gmail.com, логін починається з голосної");
tbl(db.members.find({ "contact.email": { $regex: /^[aeiou].*@gmail\.com$/i } }, { last_name: 1, "contact.email": 1 }),
    ["_id", "last_name", "contact.email"]);

step("5. $elemMatch: учасники з АКТИВНИМ абонементом дорожчим за 3000 грн (обидві умови для ОДНОГО елемента масиву)");
tbl(db.members.find({ memberships: { $elemMatch: { status: "активний", price: { $gt: 3000 } } } },
                    { last_name: 1, "memberships.plan": 1, "memberships.price": 1 }),
    ["_id", "last_name", "memberships.plan", "memberships.price"]);

step("6. $all + $size: тренування з тегами «персональне» І «пауерліфтинг»; тренування без учасників");
tbl(db.sessions.find({ tags: { $all: ["персональне", "пауерліфтинг"] } }, { title: 1, tags: 1 }));
tbl(db.sessions.find({ participants: { $size: 0 } }, { title: 1, participants: 1 }));

step("7. Комбінований запит: групові тренування у грудні АБО з вільними місцями ≥ 9 і рівнем «початковий»");
tbl(db.sessions.find({
  type: "групове",
  $or: [
    { date: { $gte: ISODate("2026-12-01"), $lt: ISODate("2027-01-01") } },
    { $and: [{ level: "початковий" }, { $expr: { $gte: [{ $subtract: ["$max_participants", { $size: "$participants" }] }, 9] } }] }
  ]
}, { title: 1, date: 1, max_participants: 1, participants: 1 }));

step("8. $or з $regex по кількох полях: усе, що стосується «йог» у назві або описі");
tbl(db.sessions.find({ $or: [{ title: /йог/i }, { description: /йог/i }] }, { title: 1, trainer_id: 1 }));
```

![alt text](image-15.png)
![alt text](image-16.png)
![alt text](image-17.png)

## 3.2 Агрегаційні запити (pipeline)

- **підрахунок за категоріями** — кількість проданих абонементів кожного типу і виручка (`$unwind` масиву абонементів + `$group`);
- **середні значення** — середня зарплата, стаж і рейтинг тренерів за спеціалізацією, середній вік учасників за статтю (`$avg`, `$dateDiff`);
- **групування та сортування** — заповненість тренувань за філіями, статистика 300 000 відвідувань за типом заняття, відвідування по місяцях з розбивкою за філіями (двоетапне групування + `$arrayToObject`);
- `$bucket` — розподіл учасників за кількістю відвідувань, `$facet` — кілька звітів за один прохід.

```javascript
// Рівень 2, крок 9. Агрегаційні запити (aggregation pipeline)
load("/lab06/lib/common.js");

title("Крок 9. Агрегації");

step("1. Підрахунок за категоріями: кількість проданих абонементів кожного типу та виручка");
tbl(db.members.aggregate([
  { $unwind: "$memberships" },
  { $group: { _id: "$memberships.plan", sold: { $sum: 1 }, revenue: { $sum: "$memberships.price" } } },
  { $sort: { revenue: -1 } },
  { $project: { _id: 0, plan: "$_id", sold: 1, revenue: 1 } }
]), ["plan", "sold", "revenue"]);

step("2. Середні значення: середня зарплата, стаж і рейтинг тренерів за спеціалізацією");
tbl(db.trainers.aggregate([
  { $unwind: "$specializations" },
  { $group: { _id: "$specializations", trainers: { $sum: 1 }, avg_salary: { $avg: "$salary" },
              avg_experience: { $avg: "$experience_years" }, avg_rating: { $avg: "$rating" } } },
  { $match: { trainers: { $gte: 2 } } },
  { $sort: { avg_salary: -1 } },
  { $project: { _id: 0, specialization: "$_id", trainers: 1, avg_salary: { $round: ["$avg_salary", 0] },
                avg_experience: { $round: ["$avg_experience", 1] }, avg_rating: { $round: ["$avg_rating", 2] } } }
]), ["specialization", "trainers", "avg_salary", "avg_experience", "avg_rating"]);

step("3. Групування та сортування: завантаженість тренувань за філією (заповненість, %)");
tbl(db.sessions.aggregate([
  { $group: { _id: "$branch", sessions: { $sum: 1 }, places: { $sum: "$max_participants" },
              booked: { $sum: { $size: "$participants" } } } },
  { $addFields: { fill_pct: { $round: [{ $multiply: [{ $divide: ["$booked", "$places"] }, 100] }, 1] } } },
  { $lookup: { from: "branches", localField: "_id", foreignField: "_id", as: "b" } },
  { $project: { _id: 0, branch: { $concat: ["$_id", " ", { $first: "$b.name" }] }, sessions: 1, places: 1, booked: 1, fill_pct: 1 } },
  { $sort: { fill_pct: -1 } }
]), ["branch", "sessions", "places", "booked", "fill_pct"]);

step("4. Середній вік учасників за статтю ($dateDiff)");
tbl(db.members.aggregate([
  { $group: { _id: "$gender", members: { $sum: 1 },
              avg_age: { $avg: { $dateDiff: { startDate: "$birth_date", endDate: ISODate("2026-11-29"), unit: "year" } } } } },
  { $project: { _id: 0, gender: { $cond: [{ $eq: ["$_id", "ж"] }, "жінки", "чоловіки"] }, members: 1, avg_age: { $round: ["$avg_age", 1] } } }
]), ["gender", "members", "avg_age"]);

step("5. 300 000 відвідувань: кількість, середня тривалість і калорії за типом тренування");
tbl(db.visits.aggregate([
  { $group: { _id: "$session_type", visits: { $sum: 1 }, avg_min: { $avg: "$duration_min" }, avg_kcal: { $avg: "$calories" } } },
  { $sort: { visits: -1 } },
  { $project: { _id: 0, type: "$_id", visits: 1, avg_min: { $round: ["$avg_min", 1] }, avg_kcal: { $round: ["$avg_kcal", 0] } } }
]), ["type", "visits", "avg_min", "avg_kcal"]);

step("6. Відвідування по місяцях 2026 року з розбивкою за філіями ($dateToString + вкладене групування)");
tbl(db.visits.aggregate([
  { $match: { visit_date: { $gte: ISODate("2026-06-01"), $lt: ISODate("2026-12-01") } } },
  { $group: { _id: { month: { $dateToString: { format: "%Y-%m", date: "$visit_date" } }, branch: "$branch" }, n: { $sum: 1 } } },
  { $group: { _id: "$_id.month", total: { $sum: "$n" }, by_branch: { $push: { k: "$_id.branch", v: "$n" } } } },
  { $sort: { _id: 1 } },
  { $replaceWith: { $mergeObjects: [{ month: "$_id", total: "$total" }, { $arrayToObject: "$by_branch" }] } },
  { $project: { month: 1, total: 1, B1: 1, B2: 1, B3: 1 } }
]), ["month", "total", "B1", "B2", "B3"]);

step("7. $bucket: розподіл учасників за кількістю відвідувань");
tbl(db.members.aggregate([
  { $bucket: { groupBy: "$visits_count", boundaries: [0, 1, 20, 50, 1000], default: "інше",
               output: { members: { $sum: 1 }, names: { $push: "$last_name" } } } }
]));

step("8. $facet: кілька звітів за один прохід по тренерах");
printjson(db.trainers.aggregate([
  { $facet: {
      total: [{ $count: "trainers" }],
      by_branch: [{ $group: { _id: "$branch", n: { $sum: 1 } } }, { $sort: { _id: 1 } }],
      top3_salary: [{ $sort: { salary: -1 } }, { $limit: 3 }, { $project: { _id: 0, last_name: 1, salary: 1 } }]
  } }
]).toArray()[0]);
```

![alt text](image-18.png)
![alt text](image-19.png)
![alt text](image-20.png)

## 3.3 Складені індекси

Запит адміністратора: відвідування типу «Бокс» у філії B2 тривалістю понад 90 хв, найновіші спочатку, перші 50. У ньому є умови рівності (`branch`, `session_type`), сортування (`visit_date`) і діапазон (`duration_min`). Порівнюються три варіанти індексів, а також покривний запит.

```javascript
// Рівень 2, крок 10. Складені (compound) індекси для оптимізації складних запитів
load("/lab06/lib/common.js");

title("Крок 10. Складені індекси");

// Типовий запит адміністратора: відвідування типу «Бокс» у філії B2 тривалістю понад 90 хв,
// найновіші спочатку. Рівність (branch, session_type) + сортування (visit_date) + діапазон (duration_min).
const q = { branch: "B2", session_type: "Бокс", duration_min: { $gt: 90 } };
const run = () => db.visits.find(q).sort({ visit_date: -1 }).limit(50);

// Прибираємо складені індекси з попереднього запуску
db.visits.getIndexes().filter(i => i.name.startsWith("cx_")).forEach(i => db.visits.dropIndex(i.name));

const rows = [];
function check(label, hint) {
  const cur = hint ? run().hint(hint) : run();
  const st = planStats(cur.explain("executionStats"));
  rows.push({ variant: label, plan: st.plan, keysExamined: st.keysExamined, docsExamined: st.docsExamined,
              returned: st.returned, "avg ms": avgMs(() => (hint ? run().hint(hint) : run()).toArray(), 10) });
}

step("1. Без складеного індексу (є лише одиночні індекси кроку 6)");
check("одиночні індекси");

step("2. Складений індекс у «неправильному» порядку: діапазон перед сортуванням");
db.visits.createIndex({ branch: 1, session_type: 1, duration_min: 1, visit_date: -1 }, { name: "cx_bad_order" });
check("{branch, type, duration, date}", "cx_bad_order");

step("3. Складений індекс за правилом ESR (Equality → Sort → Range)");
db.visits.createIndex({ branch: 1, session_type: 1, visit_date: -1, duration_min: 1 }, { name: "cx_esr" });
check("ESR {branch, type, date, duration}", "cx_esr");
tbl(rows);
print("Індекс у неправильному порядку змушує MongoDB сортувати в пам'яті (стадія SORT).");
print("ESR-індекс віддає документи вже відсортованими і дочитує лише 50 потрібних.");

step("4. Покривний запит (covered query): усі поля є в індексі, документи не читаються");
db.visits.createIndex({ trainer_id: 1, visit_date: -1, calories: 1 }, { name: "cx_trainer_date_kcal" });
const cov = db.visits.find({ trainer_id: 9, visit_date: { $gte: ISODate("2026-11-01") } },
                           { _id: 0, visit_date: 1, calories: 1 }).explain("executionStats");
tbl([Object.assign({ query: "тренер 9, листопад: дата і калорії" }, planStats(cov))]);
print("docsExamined = 0 і немає стадії FETCH — відповідь зібрано лише з індексу.");

db.visits.dropIndex("cx_bad_order");   // залишаємо лише корисні індекси
step("5. Префікс складеного індексу теж використовується: запит лише за branch + session_type");
tbl([Object.assign({ query: "{branch: B1, type: Йога}" },
                   planStats(db.visits.find({ branch: "B1", session_type: "Йога" }).explain("executionStats")))]);

step("Індекси колекції visits");
tbl(db.visits.getIndexes().map(i => ({ name: i.name, key: JSON.stringify(i.key) })));
```

![alt text](image-21.png)

| Варіант | План | Переглянуто ключів | Переглянуто документів | Час, мс |
|---|---|---|---|---|
| лише одиночні індекси | IXSCAN `idx_visits_date_desc` → FETCH → фільтр | 4 363 | 4 363 | 7.0 |
| `{branch, type, duration, date}` (діапазон перед сортуванням) | IXSCAN → **SORT** → FETCH | 3 232 | 50 | 3.1 |
| **ESR** `{branch, type, date, duration}` | IXSCAN → FETCH → LIMIT | **118** | **50** | **1.0** |

Висновки: порядок полів у складеному індексі важливий. За правилом **ESR (Equality → Sort → Range)** спершу йдуть поля рівності, потім поле сортування, і лише в кінці — діапазон. Тоді індекс віддає документи вже відсортованими, і MongoDB зупиняється після 50-го. Покривний запит (`trainer_id`, `visit_date`, `calories` є в індексі, `_id` виключено з проєкції) взагалі не читає документів: `docsExamined = 0`, стадія `PROJECTION_COVERED`. Префікс складеного індексу (`branch + session_type`) теж використовується, тому окремий індекс для такого запиту не потрібен.

## 3.4 Текстовий пошук з індексом `text`

Колекція може мати лише один text-індекс, але він охоплює кілька полів з різною вагою: збіг у назві тренування (вага 10) важить більше, ніж в описі (вага 1). Показано пошук за словом, кількома словами (логічне АБО), точною фразою, виключення слова мінусом і поєднання `$text` з іншими умовами в агрегації. Релевантність — `{ $meta: "textScore" }`.

MongoDB не підтримує українську мову в text-індексі (список мов обмежений), тому використано `default_language: "none"`: слова індексуються без стемінгу. Наслідок показано в пункті 6: «тренування», «тренувань» і «тренуванні» — три різні терміни, і пошук за одним не знаходить інших. Це обмеження розв'язано в п. 4.4.

```javascript
// Рівень 2, крок 11. Текстовий пошук з індексом типу text
load("/lab06/lib/common.js");

title("Крок 11. Текстовий пошук ($text)");

// Колекція може мати лише ОДИН text-індекс; він охоплює кілька полів з різною вагою.
// MongoDB не має стемера для української мови, тому default_language: "none" —
// слова індексуються як є, без відкидання «англійських» стоп-слів. (Український пошук — крок 17.)
db.sessions.getIndexes().filter(i => i.name === "txt_sessions").forEach(() => db.sessions.dropIndex("txt_sessions"));
print(db.sessions.createIndex(
  { title: "text", description: "text", tags: "text" },
  { name: "txt_sessions", weights: { title: 10, tags: 5, description: 1 }, default_language: "none" }
));

step("1. Пошук за одним словом: «бокс»");
tbl(db.sessions.find({ $text: { $search: "бокс" } }, { title: 1, score: { $meta: "textScore" } })
               .sort({ score: { $meta: "textScore" } }));

step("2. Кілька слів = АБО: «йога розтяжка» (вища вага у збігів у назві)");
tbl(db.sessions.find({ $text: { $search: "йога розтяжка" } }, { title: 1, score: { $meta: "textScore" } })
               .sort({ score: { $meta: "textScore" } }));

step("3. Точна фраза в лапках: \"тренажерному залі\"");
tbl(db.sessions.find({ $text: { $search: "\"тренажерному залі\"" } }, { title: 1, description: 1 }));

step("4. Виключення слова через мінус: «тренування -персональне»");
tbl(db.sessions.find({ $text: { $search: "тренування -персональне" } }, { title: 1, type: 1 }));

step("5. Текстовий пошук разом з іншими умовами та агрегацією: безкоштовні заняття про «спини» або «гнучкість»");
tbl(db.sessions.aggregate([
  { $match: { $text: { $search: "спини гнучкість" }, price: 0 } },
  { $project: { title: 1, price: 1, score: { $round: [{ $meta: "textScore" }, 2] } } },
  { $sort: { score: -1 } }
]));

step("6. Обмеження без стемінгу: різні відмінки одного слова — різні терміни індексу");
["тренування", "тренувань", "тренуванні"].forEach(w =>
  print(("«" + w + "»").padEnd(14) + " → тренування _id: " +
        (db.sessions.find({ $text: { $search: w } }, { _id: 1 }).toArray().map(x => x._id).join(", ") || "нічого")));
print("Слово «тренування» не знаходить описів зі словом «тренувань» і навпаки.");
print("Цю проблему вирішує власний український пошук зі стемінгом (крок 17).");

step("План запиту: стадія TEXT_MATCH з індексу txt_sessions");
print(planStats(db.sessions.find({ $text: { $search: "кросфіт" } }).explain("executionStats")).plan);
```

![alt text](image-22.png)

## 3.5 Об'єднання колекцій оператором `$lookup`

- простий `$lookup` за `trainer_id` — аналог `LEFT JOIN trainers`;
- `$lookup` по масиву `participants` — одним етапом підтягує всіх учасників тренування (у SQL для цього потрібні два JOIN через `attendance`);
- `$lookup` з `let` і `pipeline` — для кожного учасника кількість його занять і тренери, з вкладеним `$lookup` у підконвеєрі;
- ланцюжок з двох `$lookup` — тренер → філія → дохід з платних занять;
- anti-join — тренери без жодного тренування.

```javascript
// Рівень 2, крок 12. Об'єднання колекцій оператором $lookup (аналог JOIN)
load("/lab06/lib/common.js");

title("Крок 12. $lookup");

step("1. Простий $lookup (LEFT JOIN): тренування + ім'я тренера");
tbl(db.sessions.aggregate([
  { $lookup: { from: "trainers", localField: "trainer_id", foreignField: "_id", as: "trainer" } },
  { $unwind: "$trainer" },
  { $project: { _id: 0, date: 1, title: 1, trainer: { $concat: ["$trainer.first_name", " ", "$trainer.last_name"] } } },
  { $sort: { date: 1 } }
]));

step("2. $lookup по масиву: список учасників кожного тренування (participants → members)");
tbl(db.sessions.aggregate([
  { $match: { type: "групове", "participants.0": { $exists: true } } },
  { $lookup: { from: "members", localField: "participants", foreignField: "_id", as: "people" } },
  { $project: { _id: 0, title: 1, count: { $size: "$people" }, members: "$people.last_name" } },
  { $sort: { count: -1 } },
  { $limit: 6 }
]));

step("3. $lookup з pipeline і let: для кожного учасника — кількість занять і тренери, у яких він займався");
tbl(db.members.aggregate([
  { $lookup: {
      from: "sessions",
      let: { mid: "$_id" },
      pipeline: [
        { $match: { $expr: { $in: ["$$mid", "$participants"] } } },
        { $lookup: { from: "trainers", localField: "trainer_id", foreignField: "_id", as: "t" } },
        { $project: { _id: 0, trainer: { $first: "$t.last_name" } } }
      ],
      as: "attended" } },
  { $project: { _id: 0, member: { $concat: ["$first_name", " ", "$last_name"] }, sessions: { $size: "$attended" },
                trainers: { $setUnion: ["$attended.trainer", []] } } },
  { $sort: { sessions: -1, member: 1 } }
]));

step("4. Ланцюжок $lookup: тренер → філія → кількість його тренувань і зароблено з платних занять");
tbl(db.trainers.aggregate([
  { $lookup: { from: "branches", localField: "branch", foreignField: "_id", as: "br" } },
  { $lookup: { from: "sessions", localField: "_id", foreignField: "trainer_id", as: "ss" } },
  { $project: { _id: 0, trainer: "$last_name", branch: { $first: "$br.name" }, sessions: { $size: "$ss" },
                income: { $sum: { $map: { input: "$ss", as: "s", in: { $multiply: ["$$s.price", { $size: "$$s.participants" }] } } } } } },
  { $sort: { income: -1 } }
]));

step("5. Anti-join: тренери, у яких ще немає жодного тренування в розкладі");
tbl(db.trainers.aggregate([
  { $lookup: { from: "sessions", localField: "_id", foreignField: "trainer_id", as: "s" } },
  { $match: { s: { $size: 0 } } },
  { $project: { first_name: 1, last_name: 1, specializations: 1 } }
]));
```

![alt text](image-23.png)
![alt text](image-24.png)

## 3.6 Представлення (views)

Створено три представлення для запитів, які адміністратор виконує щодня: активні абонементи з кількістю днів до завершення (`$$NOW` — значення завжди актуальне), розклад з тренером, філією і вільними місцями, статистика тренерів за 300 000 відвідувань. До представлення можна звертатися як до колекції (`find` з фільтром і сортуванням), але воно лише для читання і не зберігає даних — конвеєр виконується при кожному запиті.

```javascript
// Рівень 2, крок 13. Представлення (views) для часто використовуваних запитів
load("/lab06/lib/common.js");

title("Крок 13. Представлення (views)");

["v_active_memberships", "v_schedule", "v_trainer_stats"].forEach(v => db.getCollection(v).drop());

step("1. v_active_memberships — активні абонементи з кількістю днів до завершення");
db.createView("v_active_memberships", "members", [
  { $unwind: "$memberships" },
  { $match: { "memberships.status": "активний" } },
  { $project: { _id: 0, member_id: "$_id", member: { $concat: ["$last_name", " ", "$first_name"] }, phone: "$contact.phone",
                plan: "$memberships.plan", end: "$memberships.end",
                days_left: { $dateDiff: { startDate: "$$NOW", endDate: "$memberships.end", unit: "day" } } } }
]);
tbl(db.v_active_memberships.find().sort({ days_left: 1 }));

step("Запит до представлення як до звичайної колекції: абонементи, що закінчуються протягом 14 днів");
tbl(db.v_active_memberships.find({ days_left: { $lte: 14 } }, { member: 1, phone: 1, days_left: 1 }).sort({ days_left: 1 }));

step("2. v_schedule — розклад: тренування + тренер + філія + вільні місця");
db.createView("v_schedule", "sessions", [
  { $lookup: { from: "trainers", localField: "trainer_id", foreignField: "_id", as: "t" } },
  { $lookup: { from: "branches", localField: "branch", foreignField: "_id", as: "b" } },
  { $project: { _id: 0, date: 1, start: 1, title: 1, trainer: { $first: "$t.last_name" }, branch: { $first: "$b.name" },
                free_places: { $subtract: ["$max_participants", { $size: "$participants" }] } } },
  { $sort: { date: 1, start: 1 } }
]);
tbl(db.v_schedule.find({ free_places: { $gt: 0 } }));

step("3. v_trainer_stats — статистика тренерів за 300 000 відвідувань");
db.createView("v_trainer_stats", "visits", [
  { $group: { _id: "$trainer_id", visits: { $sum: 1 }, avg_kcal: { $avg: "$calories" } } },
  { $lookup: { from: "trainers", localField: "_id", foreignField: "_id", as: "t" } },
  { $project: { _id: 0, trainer: { $concat: [{ $first: "$t.first_name" }, " ", { $first: "$t.last_name" }] },
                visits: 1, avg_kcal: { $round: ["$avg_kcal", 0] } } }
]);
tbl(db.v_trainer_stats.find().sort({ visits: -1 }).limit(5));

step("Представлення в списку колекцій (type: view) і визначення v_schedule");
tbl(db.getCollectionInfos({ type: "view" }).map(v => ({ name: v.name, type: v.type, viewOn: v.options.viewOn,
                                                       stages: v.options.pipeline.length })));

step("Представлення лише для читання: спроба вставки");
try { db.v_schedule.insertOne({ title: "x" }); } catch (e) { print("Помилка: " + e.message); }
```

![alt text](image-26.png)
![alt text](image-25.png)

---

# 4. Рівень 3

## 4.1 Валідація схеми з JSON Schema

До колекції `members` застосовано валідатор `$jsonSchema` (`collMod`, `validationLevel: "strict"`, `validationAction: "error"`): обов'язкові поля, типи BSON (дата народження — `date`, а не рядок), довжина рядків, шаблони телефону (`0XXXXXXXXX`) і email, переліки (`enum`) для статі, філії та статусу абонемента, схема для кожного елемента масиву `memberships` (ціна від 0 до 50 000). Перед застосуванням скрипт перевіряє запитом `{ $nor: [schema] }`, що всі наявні документи відповідають схемі.

Для зрозумілого виводу функція `tryInsert` розбирає `errInfo` помилки і показує, яке саме поле не пройшло перевірку. Валідація діє і на оновлення. У режимі `validationAction: "warn"` некоректний документ записується, а порушення лише потрапляє в журнал сервера.

```javascript
// Рівень 3, крок 14. Валідація схеми документів з використанням JSON Schema
load("/lab06/lib/common.js");

title("Крок 14. Валідація схеми ($jsonSchema)");

const memberSchema = {
  $jsonSchema: {
    bsonType: "object",
    title: "Учасник спортивного клубу",
    required: ["_id", "first_name", "last_name", "birth_date", "contact", "memberships"],
    properties: {
      _id:        { bsonType: "int", minimum: 1 },
      first_name: { bsonType: "string", minLength: 2, maxLength: 50 },
      last_name:  { bsonType: "string", minLength: 2, maxLength: 50 },
      birth_date: { bsonType: "date", description: "дата народження — тип Date, не рядок" },
      gender:     { enum: ["ч", "ж"] },
      contact: {
        bsonType: "object",
        required: ["phone"],
        properties: {
          phone: { bsonType: "string", pattern: "^0[0-9]{9}$", description: "український номер 0XXXXXXXXX" },
          email: { bsonType: "string", pattern: "^[^@\\s]+@[^@\\s]+\\.[a-z]{2,}$" }
        }
      },
      home_branch:  { enum: ["B1", "B2", "B3", "B4"] },
      goals:        { bsonType: "array", maxItems: 5, uniqueItems: true, items: { bsonType: "string" } },
      visits_count: { bsonType: "int", minimum: 0 },
      memberships: {
        bsonType: "array",
        items: {
          bsonType: "object",
          required: ["plan", "price", "start", "end", "status"],
          properties: {
            plan:   { bsonType: "string" },
            price:  { bsonType: ["int", "double"], minimum: 0, maximum: 50000 },
            start:  { bsonType: "date" },
            end:    { bsonType: "date" },
            status: { enum: ["активний", "завершений", "заморожений"] }
          }
        }
      }
    }
  }
};

step("1. Перевірка: чи всі наявні документи відповідають схемі (до її застосування)");
print("Документів, що НЕ відповідають схемі: " + db.members.countDocuments({ $nor: [memberSchema] }));

step("2. Застосування валідатора до колекції members (collMod)");
print("collMod: ok = " + db.runCommand({ collMod: "members", validator: memberSchema, validationLevel: "strict", validationAction: "error" }).ok);
const opts = db.getCollectionInfos({ name: "members" })[0].options;
print("validationLevel = " + opts.validationLevel + ", validationAction = " + opts.validationAction +
      ", обов'язкові поля: " + opts.validator.$jsonSchema.required.join(", "));

// Допоміжна функція: спроба вставки з коротким поясненням причини відмови
function tryInsert(label, doc) {
  try {
    db.members.insertOne(doc);
    print("[OK]      " + label);
  } catch (e) {
    const details = [];
    (function walk(node, path) {
      if (!node) return;
      (node.propertiesNotSatisfied || []).forEach(p => (p.details || []).forEach(dd => walk(dd, path + p.propertyName + ".")));
      (node.missingProperties || []).forEach(m => details.push("немає поля " + path + m));
      if (node.operatorName && !node.propertiesNotSatisfied && !node.missingProperties && node.reason)
        details.push(path.replace(/\.$/, "") + ": " + node.operatorName + " (" + node.reason + ")");
      (node.details || []).forEach(dd => walk(dd, path));
      (node.schemaRulesNotSatisfied || []).forEach(dd => walk(dd, path));
    })(e.errInfo && e.errInfo.details, "");
    print("[ВІДХИЛЕНО] " + label + " → " + (details.join("; ") || e.message));
  }
}

step("3. Тести валідації");
const ok = {
  _id: 12, first_name: "Віталій", last_name: "Мазурук", birth_date: ISODate("1995-03-03"), gender: "ч",
  contact: { phone: "0991234567", email: "vitalii@ukr.net" }, home_branch: "B2", goals: ["сила"],
  memberships: [{ plan: "Місячний", price: 800, start: ISODate("2026-12-01"), end: ISODate("2027-01-01"), status: "активний" }],
  visits_count: 0
};
tryInsert("коректний документ", ok);
tryInsert("немає прізвища і абонементів", { _id: 13, first_name: "Без", birth_date: ISODate("2000-01-01"), contact: { phone: "0991111111" } });
tryInsert("телефон у форматі +380 і хибний email",
          Object.assign({}, ok, { _id: 14, contact: { phone: "+380991234567", email: "not-an-email" } }));
tryInsert("дата народження рядком",
          Object.assign({}, ok, { _id: 15, contact: { phone: "0992223344" }, birth_date: "1995-03-03" }));
tryInsert("неіснуючий статус і від'ємна ціна абонемента",
          Object.assign({}, ok, { _id: 16, contact: { phone: "0993334455" },
            memberships: [{ plan: "Місячний", price: -100, start: ISODate("2026-12-01"), end: ISODate("2027-01-01"), status: "оплачений" }] }));
tryInsert("неіснуюча філія B9", Object.assign({}, ok, { _id: 17, contact: { phone: "0994445566" }, home_branch: "B9" }));

step("4. Валідація діє і на оновлення");
try {
  db.members.updateOne({ _id: 1 }, { $set: { "contact.phone": "12345" } });
} catch (e) { print("[ВІДХИЛЕНО] updateOne contact.phone = '12345' → " + e.message.split(":")[0]); }
try {
  db.members.updateOne({ _id: 1 }, { $set: { visits_count: -5 } });
} catch (e) { print("[ВІДХИЛЕНО] updateOne visits_count = -5 → " + e.message.split(":")[0]); }
res(db.members.updateOne({ _id: 1 }, { $inc: { visits_count: NumberInt(1) } }));

step("5. Режим validationAction: \"warn\" — документ записується, а порушення лише логуються");
db.runCommand({ collMod: "members", validationAction: "warn" });
tryInsert("неіснуюча філія у режимі warn", Object.assign({}, ok, { _id: 18, contact: { phone: "0995556677" }, home_branch: "B9" }));
db.members.deleteOne({ _id: 18 });
db.runCommand({ collMod: "members", validationAction: "error" });
print("Повернуто validationAction = error. Документів у members: " + db.members.countDocuments());
```

![alt text](image-27.png)

## 4.2 Геопросторові та TTL-індекси

Координати філій і адрес учасників зберігаються як GeoJSON `Point` (`[довгота, широта]`, м. Луцьк), на них створено індекси `2dsphere`. Запити:

- `$near` — філії від найближчої до найдальшої від Театральної площі в радіусі 3 км;
- `$geoNear` в агрегації — відстань до кожної філії в метрах (Центральний 882 м, Східний 2 691 м, Вокзальний 2 943 м, Північний 3 471 м);
- найближча філія для кожного учасника: у Назара Климчука найближчою виявилась не його домашня філія — це підказка адміністратору;
- `$geoWithin` + `$centerSphere` — учасники в радіусі 1,5 км від філії «Вокзальний» (радіус у радіанах = км / 6378,1);
- `$geoWithin` + `Polygon` — учасники в межах умовного центру міста.

**TTL-індекс** (`expireAfterSeconds: 30`) автоматично видаляє тимчасові QR-перепустки на одне відвідування. Фоновий TTL-монітор за замовчуванням запускається раз на 60 с; для швидкої демонстрації в `docker-compose.yml` встановлено `ttlMonitorSleepSecs=10`. Перепустки, створені 10 і 5 хв тому, зникли через кілька секунд, перепустка «щойно» — приблизно через 30 с, а документ, у якому `created_at` — рядок, а не дата, TTL-індекс ігнорує.

```javascript
// Рівень 3, крок 15. Геопросторові індекси (2dsphere), запити за координатами та TTL-індекс
load("/lab06/lib/common.js");

title("Крок 15. Геопросторові запити та TTL-індекс");

// Координати GeoJSON: [довгота, широта]. Площа Театральна у центрі Луцька:
const center = { type: "Point", coordinates: [25.3244, 50.7393] };

step("1. Індекси 2dsphere на філіях і адресах учасників");
print(db.branches.createIndex({ location: "2dsphere" }, { name: "geo_branches" }));
print(db.members.createIndex({ "address.location": "2dsphere" }, { name: "geo_members" }));

step("2. $near: філії від найближчої до найдальшої від Театральної площі (до 3 км)");
tbl(db.branches.find({ location: { $near: { $geometry: center, $maxDistance: 3000 } } }, { name: 1, address: 1 }));

step("3. $geoNear (агрегація): відстань від Театральної площі до кожної філії, м");
tbl(db.branches.aggregate([
  { $geoNear: { near: center, distanceField: "distance_m", spherical: true } },
  { $project: { name: 1, address: 1, distance_m: { $round: ["$distance_m", 0] } } }
]));

step("4. Найближча філія для кожного учасника ($geoNear з координатами його адреси) і чи збігається з домашньою");
// $geoNear не приймає змінну з $lookup, тому для кожного учасника виконується окремий запит
tbl(db.members.find({ "address.location": { $exists: true } }).toArray().map(m => {
  const n = db.branches.aggregate([
    { $geoNear: { near: m.address.location, distanceField: "dist", spherical: true } },
    { $limit: 1 }
  ]).toArray()[0];
  return { member: m.last_name, city: m.address.city, home_branch: m.home_branch,
           nearest: n._id + " " + n.name, distance_m: Math.round(n.dist), same: m.home_branch === n._id ? "так" : "ні" };
}).sort((x, y) => x.distance_m - y.distance_m));

step("5. $geoWithin + $centerSphere: учасники, що живуть у радіусі 1,5 км від філії «Вокзальний»");
const b3 = db.branches.findOne({ _id: "B3" }).location.coordinates;
tbl(db.members.find({ "address.location": { $geoWithin: { $centerSphere: [b3, 1.5 / 6378.1] } } },
                    { first_name: 1, last_name: 1, "address.street": 1 }),
    ["_id", "first_name", "last_name", "address.street"]);

step("6. $geoWithin + $polygon (GeoJSON Polygon): учасники в межах умовного центру міста");
const downtown = { type: "Polygon", coordinates: [[
  [25.3150, 50.7360], [25.3420, 50.7360], [25.3420, 50.7520], [25.3150, 50.7520], [25.3150, 50.7360]
]] };
tbl(db.members.find({ "address.location": { $geoWithin: { $geometry: downtown } } }, { last_name: 1, "address.street": 1 }),
    ["_id", "last_name", "address.street"]);
print("Тарас Шевчук (м. Струмівка) і учасники околиць у полігон не потрапили.");

// ----------------------------------------------------------------------- TTL
step("7. TTL-індекс: тимчасові QR-перепустки на одне відвідування живуть 30 секунд");
db.day_passes.drop();
print(db.day_passes.createIndex({ created_at: 1 }, { name: "ttl_day_passes", expireAfterSeconds: 30 }));
const now = Date.now();
db.day_passes.insertMany([
  { code: "QR-1001", member_id: 9, branch: "B3", created_at: new Date(now - 10 * 60 * 1000) },  // створено 10 хв тому
  { code: "QR-1002", member_id: 4, branch: "B3", created_at: new Date(now - 5 * 60 * 1000) },   // 5 хв тому
  { code: "QR-1003", member_id: 1, branch: "B1", created_at: new Date(now) },                   // щойно
  { code: "QR-1004", member_id: 2, branch: "B1", created_at: "не дата" }                        // TTL ігнорує не-дати
]);
const showPasses = () => tbl(db.day_passes.aggregate([{ $project: { _id: 0, code: 1, member_id: 1, branch: 1,
  created_at: { $cond: [{ $eq: [{ $type: "$created_at" }, "date"] },
                        { $dateToString: { format: "%H:%M:%S", date: "$created_at", timezone: "Europe/Kyiv" } }, "$created_at"] } } }]));
print("Зараз " + new Date().toLocaleTimeString("uk-UA", { timeZone: "Europe/Kyiv" }));
showPasses();

print("Чекаємо, поки фоновий TTL-монітор видалить прострочені перепустки (ttlMonitorSleepSecs = 10)...");
let waited = 0;
while (db.day_passes.countDocuments({ code: { $in: ["QR-1001", "QR-1002"] } }) > 0 && waited < 90) { sleep(2000); waited += 2; }
print("Через ~" + waited + " с залишились:");
showPasses();

print("Чекаємо, поки перепустці QR-1003 мине 30 с...");
while (db.day_passes.countDocuments({ code: "QR-1003" }) > 0 && waited < 120) { sleep(2000); waited += 2; }
print("Через ~" + waited + " с від вставки залишились:");
showPasses();
print("QR-1004 не видаляється: TTL-індекс ігнорує документи, у яких поле created_at — не дата.");
```

![alt text](image-28.png)
![alt text](image-29.png)

## 4.3 Система версіонування документів

Версіонування застосовано до прайс-листа тарифів клубу (`plans`): ціни змінюються, а бухгалтерії потрібна історія, хто і коли змінив тариф.

Принцип роботи (`lib/versioning.js`):

- у документі зберігається поточний стан і номер версії `_version`, а також `_updated_at` і `_updated_by`;
- у колекцію `plans_changes` для кожної версії пишеться **лише різниця** — список змінених полів зі старим і новим значенням, автор, час і коментар. Повна копія документа не дублюється, тому історія займає мало місця;
- зміна документа і запис у журнал виконуються в одній **транзакції** (`session.withTransaction`), тому вони або відбуваються разом, або не відбуваються взагалі;
- **оптимістичне блокування**: оновлення застосовується лише до документа з очікуваною `_version`, тож одночасні зміни двох менеджерів не перезапишуть одна одну;
- `Versioning.at(id, v)` відновлює будь-яку стару версію, «відмотуючи» зміни новіших версій у зворотному порядку, а `rollback(id, v)` повертає документ до версії v. Сам відкат записується як нова версія, тому історія не переписується.

```javascript
// Система версіонування документів.
// Ідея: у самому документі зберігається лише поточний стан і номер версії (_version),
// а в колекції <назва>_changes — журнал змін: для кожної версії ЛИШЕ змінені поля (старе → нове значення).
// Так історія займає мало місця, а будь-яку попередню версію можна відновити, «відмотавши» зміни назад.
// Зміна документа і запис у журнал виконуються в одній транзакції (потрібен набір реплік).

var Versioning = {
  // Поля, які не версіонуються
  SKIP: ["_id", "_version", "_updated_at", "_updated_by"],

  changesOf(coll) { return coll.getDB().getCollection(coll.getName() + "_changes"); },

  // Порівняння двох станів документа: список {field, old, new}; видалене поле має new = undefined
  diff(before, after) {
    const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
    const out = [];
    keys.forEach(k => {
      if (Versioning.SKIP.includes(k)) return;
      const a = before ? before[k] : undefined, b = after ? after[k] : undefined;
      if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ field: k, old: a === undefined ? null : a, new: b === undefined ? null : b,
                                                              removed: b === undefined, added: a === undefined });
    });
    return out;
  },

  // Перший запис документа: версія 1
  insert(coll, doc, user) {
    const session = coll.getDB().getMongo().startSession();
    try {
      session.withTransaction(() => {
        const c = session.getDatabase(coll.getDB().getName()).getCollection(coll.getName());
        const full = Object.assign({}, doc, { _version: 1, _updated_at: new Date(), _updated_by: user });
        c.insertOne(full);
        Versioning.changesOf(c).insertOne({ doc_id: doc._id, version: 1, at: full._updated_at, by: user,
                                            comment: "створення", changes: Versioning.diff({}, doc) });
      });
    } finally { session.endSession(); }
  },

  // Оновлення з будь-якими операторами ($set, $inc, $push ...) і записом змін у журнал
  update(coll, id, update, user, comment) {
    const session = coll.getDB().getMongo().startSession();
    let version;
    try {
      session.withTransaction(() => {
        const c = session.getDatabase(coll.getDB().getName()).getCollection(coll.getName());
        const before = c.findOne({ _id: id });
        if (!before) throw new Error("Документ " + id + " не знайдено");
        version = (before._version || 1) + 1;
        const upd = Object.assign({}, update);
        upd.$set = Object.assign({}, upd.$set, { _updated_at: new Date(), _updated_by: user });
        upd.$inc = Object.assign({}, upd.$inc, { _version: 1 });
        // Оптимістичне блокування: оновлюємо, лише якщо версія не змінилась
        const r = c.updateOne({ _id: id, _version: before._version }, upd);
        if (r.modifiedCount !== 1) throw new Error("Конфлікт версій документа " + id);
        const after = c.findOne({ _id: id });
        Versioning.changesOf(c).insertOne({ doc_id: id, version: version, at: after._updated_at, by: user,
                                            comment: comment || "", changes: Versioning.diff(before, after) });
      });
    } finally { session.endSession(); }
    return version;
  },

  // Стан документа на момент версії v: беремо поточний і скасовуємо зміни новіших версій
  at(coll, id, v) {
    const doc = coll.findOne({ _id: id });
    const newer = Versioning.changesOf(coll).find({ doc_id: id, version: { $gt: v } }).sort({ version: -1 }).toArray();
    newer.forEach(entry => entry.changes.forEach(ch => {
      if (ch.added) delete doc[ch.field]; else doc[ch.field] = ch.old;
    }));
    doc._version = v;
    return doc;
  },

  // Відкат до версії v — це теж нова версія (історія не переписується)
  rollback(coll, id, v, user) {
    const target = Versioning.at(coll, id, v);
    const current = coll.findOne({ _id: id });
    const $set = {}, $unset = {};
    Versioning.diff(current, target).forEach(ch => {
      if (ch.removed) $unset[ch.field] = ""; else $set[ch.field] = ch.new;
    });
    const upd = { $set };
    if (Object.keys($unset).length) upd.$unset = $unset;
    return Versioning.update(coll, id, upd, user, "відкат до версії " + v);
  },

  history(coll, id) {
    return Versioning.changesOf(coll).find({ doc_id: id }).sort({ version: 1 }).toArray().map(e => ({
      version: e.version, at: e.at.toLocaleString("uk-UA", { timeZone: "Europe/Kyiv" }), by: e.by, comment: e.comment,
      changes: e.changes.map(ch => ch.field + ": " + JSON.stringify(ch.old) + " → " + JSON.stringify(ch.new)).join("; ")
    }));
  }
};
```

```javascript
// Рівень 3, крок 16. Система версіонування документів зі збереженням історії змін
// Застосування: прайс-лист абонементів клубу (ціни змінюються, а бухгалтерії потрібна історія).
load("/lab06/lib/common.js");
load("/lab06/lib/versioning.js");

title("Крок 16. Версіонування документів (колекції plans + plans_changes)");

db.plans.drop();
db.plans_changes.drop();
db.createCollection("plans");
db.createCollection("plans_changes");   // колекції треба створити до транзакцій
db.plans_changes.createIndex({ doc_id: 1, version: 1 }, { unique: true, name: "uq_doc_version" });

step("1. Створення тарифів (версія 1)");
[
  { _id: "monthly",   name: "Місячний",    months: 1,  price: 800,  zones: ["тренажерний зал"] },
  { _id: "quarterly", name: "Квартальний", months: 3,  price: 2100, zones: ["тренажерний зал", "групові"] },
  { _id: "vip_year",  name: "VIP Рік",     months: 12, price: 15000, zones: ["усі зали", "басейн", "сауна"] }
].forEach(p => Versioning.insert(db.plans, p, "admin"));
tbl(db.plans.find(), ["_id", "name", "price", "zones", "_version", "_updated_by"]);

step("2. Кілька змін тарифу «Квартальний» різними користувачами");
Versioning.update(db.plans, "quarterly", { $set: { price: 2300 } }, "manager_olena", "індексація цін з 01.12");
Versioning.update(db.plans, "quarterly", { $push: { zones: "басейн" }, $set: { promo: "-10% студентам" } }, "manager_olena", "додано басейн та акцію");
Versioning.update(db.plans, "quarterly", { $set: { price: 2250 }, $unset: { promo: "" } }, "director", "акцію скасовано, ціну знижено");
printjson(db.plans.findOne({ _id: "quarterly" }));

step("3. Історія змін документа (зберігаються лише змінені поля)");
tbl(Versioning.history(db.plans, "quarterly"));

step("4. Перегляд будь-якої попередньої версії без зміни документа");
tbl([1, 2, 3, 4].map(v => Versioning.at(db.plans, "quarterly", v)), ["_version", "price", "zones", "promo"]);

step("5. Відкат до версії 3 (сам відкат записується як нова версія 5)");
const v = Versioning.rollback(db.plans, "quarterly", 3, "director");
print("Нова версія: " + v);
tbl(db.plans.find({ _id: "quarterly" }), ["_id", "price", "zones", "promo", "_version", "_updated_by"]);
tbl(Versioning.history(db.plans, "quarterly").slice(-1));

step("6. Захист від одночасного редагування (оптимістичне блокування за _version)");
// Імітуємо «застарілий» запис: хтось інший уже змінив документ, а ми оновлюємо за старою версією
const stale = db.plans.updateOne({ _id: "quarterly", _version: 2 }, { $set: { price: 1 } });
print("Оновлення за застарілою версією 2: matchedCount = " + stale.matchedCount + " — зміну не застосовано");

step("7. Атомарність транзакції: якщо запис у журнал не вдався, зміна документа теж скасовується");
// Штучно «займаємо» в журналі номер версії 2 для тарифу monthly — вставка запису журналу порушить унікальний індекс
db.plans_changes.insertOne({ doc_id: "monthly", version: 2, by: "test", changes: [] });
try {
  Versioning.update(db.plans, "monthly", { $set: { price: 900 } }, "admin", "має відкотитися");
} catch (e) { print("Помилка в транзакції: " + e.message.split(" collection:")[0]); }
const m = db.plans.findOne({ _id: "monthly" });
print("Тариф monthly після невдалої транзакції: price = " + m.price + ", _version = " + m._version + " (не змінився)");
db.plans_changes.deleteOne({ doc_id: "monthly", by: "test" });

step("8. Статистика журналу");
tbl(db.plans_changes.aggregate([
  { $group: { _id: "$doc_id", versions: { $max: "$version" }, editors: { $addToSet: "$by" }, last_change: { $max: "$at" } } },
  { $sort: { versions: -1 } }
]));
```

![alt text](image-30.png)
![alt text](image-31.png)

Пункт 7 перевіряє атомарність: номер версії в журналі штучно зайнято, тому запис у журнал порушує унікальний індекс `{doc_id, version}`. Транзакція скасовується повністю: ціна тарифу і `_version` залишаються попередніми.

## 4.4 Повнотекстовий пошук з підтримкою української мови

Вбудований text-індекс не має українського стемера (п. 3.4), тому реалізовано власний пошук (`lib/uk_search.js`):

1. **нормалізація** — нижній регістр, усі види апострофа (`'`, `’`, `ʼ`) прибираються, тож «м'язи» і «м’язи» однакові;
2. **токенізація** за літерами української абетки, відкидаються стоп-слова (і, та, з, для, на…);
3. **легкий стемер** — відкидається відмінкове закінчення і стискається подвоєна кінцева приголосна: «тренування», «тренуванні», «тренувань», «тренуваннями» → `тренуван`;
4. основи слів зберігаються в масиві `search_stems` з multikey-індексом;
5. пошук — за префіксом основи (`/^основа/`, що використовує індекс), релевантність — кількість знайдених слів запиту.

Додатково показано **collation `uk`**: без нього рядки сортуються за кодами Unicode, і «Ґанна» опиняється після «Юлії», а «Іван» — перед «Андрієм». З `collation: { locale: "uk" }` порядок відповідає українській абетці, а `strength: 2` дає пошук без урахування регістру («ПЕТРЕНКО» = «Петренко»).

```javascript
// Повнотекстовий пошук з підтримкою української мови.
// MongoDB не має українського стемера (text-індекс підтримує лише ~15 мов), тому стемінг зроблено вручну:
//   1) нормалізація: нижній регістр, різні апострофи (' ’ ʼ `) прибираються, «м'язи» = «мязи»;
//   2) токенізація за літерами української абетки та цифрами, відкидаються стоп-слова;
//   3) легкий стемер: відкидається закінчення (відмінок/число), подвоєна кінцева приголосна стискається
//      (тренування → тренуван, тренуванні → тренуван, тренувань → тренуван);
//   4) основи слів зберігаються в масиві search_stems з multikey-індексом;
//   5) пошук — за префіксом основи (^основа), що використовує індекс; релевантність = кількість збігів.

var UkSearch = {
  STOP: new Set(["і", "й", "та", "а", "але", "або", "в", "у", "на", "з", "із", "зі", "до", "для", "по", "від", "при",
                 "після", "над", "під", "о", "об", "за", "що", "це", "як", "не", "чи", "все", "всі", "весь", "дня", "й"]),

  // закінчення від довших до коротших
  ENDINGS: ["ями", "ами", "ові", "еві", "ого", "ому", "ими", "іми", "ій", "ий", "ою", "ею", "их", "іх", "ах", "ях",
            "ом", "ем", "ів", "ей", "ам", "ям", "ь", "а", "я", "у", "ю", "і", "и", "о", "е", "є", "ї"],

  normalize(text) {
    return String(text || "").toLowerCase().replace(/['’ʼ`]/g, "").replace(/ё/g, "е");
  },

  tokens(text) {
    return UkSearch.normalize(text).split(/[^a-zа-щьюяєіїґ0-9]+/).filter(w => w.length > 1 && !UkSearch.STOP.has(w));
  },

  stem(word) {
    let w = word;
    for (const e of UkSearch.ENDINGS) {
      if (w.length - e.length >= 3 && w.endsWith(e)) { w = w.slice(0, -e.length); break; }
    }
    if (w.length > 3 && w[w.length - 1] === w[w.length - 2]) w = w.slice(0, -1);   // тренуванн → тренуван
    return w;
  },

  stems(text) {
    return [...new Set(UkSearch.tokens(text).map(UkSearch.stem))];
  },

  // Заповнює поле search_stems у колекції з указаних полів і створює індекс
  build(coll, fields) {
    coll.find().forEach(doc => {
      const text = fields.map(f => [].concat(doc[f] || []).join(" ")).join(" ");
      coll.updateOne({ _id: doc._id }, { $set: { search_stems: UkSearch.stems(text) } });
    });
    coll.createIndex({ search_stems: 1 }, { name: "idx_" + coll.getName() + "_stems" });
  },

  escape(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); },

  // Пошук: повертає документи, впорядковані за кількістю знайдених слів запиту
  search(coll, query, projection) {
    const q = UkSearch.stems(query);
    if (q.length === 0) return [];
    return coll.aggregate([
      { $match: { search_stems: { $in: q.map(s => new RegExp("^" + UkSearch.escape(s))) } } },
      { $addFields: { score: { $size: { $filter: { input: q, as: "q", cond: {
          $anyElementTrue: [{ $map: { input: "$search_stems", as: "s",
                                      in: { $eq: [{ $indexOfCP: ["$$s", "$$q"] }, 0] } } }] } } } } } },
      { $sort: { score: -1, _id: 1 } },
      { $project: Object.assign({ score: 1 }, projection || {}) }
    ]).toArray();
  }
};
```

```javascript
// Рівень 3, крок 17. Повнотекстовий пошук з підтримкою української мови
load("/lab06/lib/common.js");
load("/lab06/lib/uk_search.js");

title("Крок 17. Український повнотекстовий пошук");

step("1. Стемер: різні форми слова зводяться до однієї основи");
tbl(["тренування", "тренуванні", "тренувань", "тренуваннями", "бокс", "боксу", "боксом",
     "йога", "йогою", "м'язів", "м’язи", "спини", "спина", "розтяжка", "розтяжку"]
    .map(w => ({ word: w, stem: UkSearch.stem(UkSearch.tokens(w)[0]) })));

step("2. Індексація: основи слів назви, опису і тегів тренувань, біографії і спеціалізацій тренерів");
UkSearch.build(db.sessions, ["title", "description", "tags"]);
UkSearch.build(db.trainers, ["bio", "specializations"]);
printjson(db.sessions.findOne({ _id: 3 }, { _id: 0, title: 1, search_stems: 1 }));

function compare(query) {
  const words = query.split(/\s+/).join(" ");
  const builtIn = db.sessions.find({ $text: { $search: words } }, { _id: 1 }).toArray().map(x => x._id);
  const ours = UkSearch.search(db.sessions, query, { title: 1 });
  print("\nЗапит: «" + query + "»   основи: " + UkSearch.stems(query).join(", "));
  print("  $text (без стемінгу) знайшов _id: " + (builtIn.join(", ") || "нічого"));
  print("  український пошук знайшов:");
  tbl(ours, ["_id", "title", "score"]);
}

step("3. Порівняння зі стандартним $text на запитах у різних відмінках");
compare("тренуванні");
compare("заняття з боксом");
compare("вправи для м’язів спини");     // типографський апостроф
compare("йогою і розтяжкою");

step("4. Пошук тренера за описом: «силові тренування та змагання»");
tbl(UkSearch.search(db.trainers, "силові тренування та змагання", { last_name: 1, specializations: 1 }),
    ["_id", "last_name", "specializations", "score"]);

step("5. Пошук використовує індекс за префіксом основи");
const ex = db.sessions.find({ search_stems: { $in: [/^тренуван/, /^спин/] } }).explain("executionStats");
tbl([planStats(ex)]);

step("6. Українське порівняння рядків (collation uk): сортування з Є, І, Ї, Ґ і пошук без урахування регістру");
db.members.insertOne({ _id: 20, first_name: "Ґанна", last_name: "Єрмоленко", birth_date: ISODate("1999-01-01"),
                       contact: { phone: "0661110020" }, memberships: [] });
db.members.insertOne({ _id: 21, first_name: "Їжак", last_name: "Тестовий", birth_date: ISODate("1999-01-01"),
                       contact: { phone: "0661110021" }, memberships: [] });
const binary = db.members.find({}, { first_name: 1 }).sort({ first_name: 1 }).toArray().map(x => x.first_name);
const uk = db.members.find({}, { first_name: 1 }).sort({ first_name: 1 }).collation({ locale: "uk" }).toArray().map(x => x.first_name);
print("Без collation (за кодами Unicode): " + binary.join(", "));
print("collation { locale: \"uk\" }:       " + uk.join(", "));
print("Пошук «ПЕТРЕНКО» з collation strength 2: " +
      db.members.find({ last_name: "ПЕТРЕНКО" }).collation({ locale: "uk", strength: 2 }).toArray().map(x => x.first_name + " " + x.last_name).join(", "));
db.members.deleteMany({ _id: { $in: [20, 21] } });
```

![alt text](image-32.png)
![alt text](image-33.png)
![alt text](image-34.png)

Порівняння: на запит «тренуванні» вбудований `$text` нічого не знайшов, а український пошук — 5 тренувань. На запит «вправи для м’язів спини» `$text` повернув 9 з 12 документів, бо без стоп-слів збіг за словом «для» вважається результатом. Український пошук відкинув «для» і повернув 4 релевантні тренування, де першими йдуть ті, що містять два слова із запиту.

## 4.5 Реплікація

Набір реплік `rs0` з трьох вузлів працює від початку роботи. Скрипт `scripts/replication.sh` (`.ps1` для Windows) демонструє:

1. стан набору: PRIMARY, два SECONDARY, пріоритети, відставання реплікації;
2. запис на PRIMARY з `writeConcern: { w: "majority" }` і читання цього документа з кожного вузла окремо; спроба записати безпосередньо на SECONDARY відхиляється (`not primary`);
3. **аварію**: `docker kill sportsclub_mongo1`. Вузли, що залишились, автоматично обирають новий PRIMARY (за ~10 с). Клієнт з рядком підключення набору реплік продовжує записувати дані;
4. **повернення** `mongo1`: вузол наздоганяє пропущені зміни з oplog, отримує документ, записаний під час аварії, і завдяки пріоритету 2 знову стає PRIMARY (~12 с).

```bash
#!/usr/bin/env bash
# Демонстрація реплікації: стан rs0 → запис і читання з усіх вузлів → аварія PRIMARY → повернення вузла.
set -euo pipefail
DOCKER=${DOCKER:-docker}
M="mongosh --quiet --file"

$DOCKER exec sportsclub_mongo1 $M /lab06/replication/01_status.js
$DOCKER exec sportsclub_mongo1 $M /lab06/replication/02_write_read.js

echo; echo ">>> docker kill sportsclub_mongo1   (аварійна зупинка первинного вузла)"
$DOCKER kill sportsclub_mongo1 >/dev/null
$DOCKER exec sportsclub_mongo2 $M /lab06/replication/03_failover.js

echo; echo ">>> docker start sportsclub_mongo1  (вузол повертається)"
$DOCKER start sportsclub_mongo1 >/dev/null
$DOCKER exec sportsclub_mongo2 $M /lab06/replication/04_recovery.js
```

```javascript
// Виконується на mongo2, коли mongo1 (PRIMARY) зупинено
load("/lab06/lib/common.js");
title("Крок 18.3. Аварія первинного вузла mongo1 → автоматичні вибори");
const t0 = Date.now();
let primary = null;
while (!primary && Date.now() - t0 < 60000) {
  try { primary = rs.status().members.find(m => m.stateStr === "PRIMARY"); } catch (e) { }
  if (!primary) sleep(1000);
}
print("Новий PRIMARY: " + (primary ? primary.name : "не обрано") + " (вибори завершились за ~" + Math.round((Date.now() - t0) / 1000) + " с)");
tbl(rs.status().members.map(m => ({ node: m.name, state: m.stateStr, health: m.health,
                                    heartbeat: (m.lastHeartbeatMessage || "").slice(0, 45) })));
step("Клієнт з рядком підключення набору реплік продовжує працювати: запис під час аварії");
const conn = new Mongo("mongodb://mongo1:27017,mongo2:27017,mongo3:27017/?replicaSet=rs0&serverSelectionTimeoutMS=20000");
const r = conn.getDB("sportsclub").replication_test.insertOne({ _id: "during_failover", note: "записано, коли mongo1 був недоступний", at: new Date() },
                                                               { writeConcern: { w: "majority" } });
print("insertOne: acknowledged = " + r.acknowledged + "; документів у replication_test: " +
      conn.getDB("sportsclub").replication_test.countDocuments());
```

![alt text](image-36.png)

![alt text](image-35.png)

## 4.6 Автоматизоване резервне копіювання з `mongodump`

Скрипт `scripts/backup.sh` (для Windows — `backup.ps1`):

1. `mongodump --gzip --archive` — повна копія бази `sportsclub` в один стиснений файл з датою в назві (разом з індексами, представленнями і валідатором);
2. `mongoexport` колекції `members` у JSON — копія, яку можна відкрити й прочитати;
3. **ротація** — зберігаються лише 5 останніх копій;
4. **перевірка** — архів відновлюється `mongorestore` в окрему БД `sportsclub_restore` (`--nsFrom/--nsTo`), і для кожної колекції звіряється кількість документів та індексів;
5. **журнал** `backups/backup.log`.

Для щоденного автоматичного запуску о 02:00 — `cron` (Linux) або Планувальник завдань Windows (`schtasks`), команди наведено в коментарях скриптів.

```bash
#!/usr/bin/env bash
# Автоматизоване резервне копіювання БД sportsclub утилітою mongodump.
#   1) повний дамп у стиснений архів backups/sportsclub_<дата>.archive.gz
#   2) окремий JSON-експорт колекції members (mongoexport) — читабельна копія
#   3) ротація: зберігаються лише KEEP останніх архівів
#   4) перевірка: архів відновлюється в БД sportsclub_restore і кількість документів звіряється
#   5) журнал роботи — backups/backup.log
# Щоденний запуск о 02:00 (Linux, crontab -e):
#   0 2 * * * cd /шлях/до/lab06-mongodb && bash scripts/backup.sh >/dev/null 2>&1
set -euo pipefail
DOCKER=${DOCKER:-docker}
KEEP=${KEEP:-5}
cd "$(dirname "$0")/.."
STAMP=$(date +%Y%m%d_%H%M%S)
ARCHIVE=/backups/sportsclub_${STAMP}.archive.gz
X="$DOCKER exec sportsclub_mongo1"

log() { echo "[$(date '+%F %T')] $*" | tee -a backups/backup.log; }

log "Початок резервного копіювання"
$X mongodump --quiet --db sportsclub --gzip --archive="$ARCHIVE"
log "mongodump → $ARCHIVE"
$X mongoexport --quiet --db sportsclub --collection members --jsonArray --pretty --out "/backups/members_${STAMP}.json"
log "mongoexport members → /backups/members_${STAMP}.json"

# Ротація всередині контейнера (однаково працює з Linux, macOS і Windows)
$X sh -c "ls -1t /backups/sportsclub_*.archive.gz | tail -n +$((KEEP + 1)) | xargs -r rm -f; \
          ls -1t /backups/members_*.json | tail -n +$((KEEP + 1)) | xargs -r rm -f"
log "Ротація: залишено останні $KEEP копій"

# Перевірне відновлення в окрему БД
$X mongorestore --quiet --gzip --archive="$ARCHIVE" --nsFrom 'sportsclub.*' --nsTo 'sportsclub_restore.*' --drop
$X mongosh --quiet --file /lab06/backup/verify_restore.js | tee -a backups/backup.log

echo; echo "Файли резервних копій:"
$X sh -c 'ls -lh /backups | grep -v "^total"'
```

```javascript
// Перевірка резервної копії: порівняння кількості документів у sportsclub і відновленій sportsclub_restore
const src = db.getSiblingDB("sportsclub"), dst = db.getSiblingDB("sportsclub_restore");
const names = src.getCollectionInfos({ type: "collection" }).map(c => c.name).filter(n => !n.startsWith("system.")).sort();
let ok = true;
const rows = names.map(n => {
  const a = src[n].countDocuments(), b = dst[n].countDocuments();
  const ia = src[n].getIndexes().length, ib = dst[n].getIndexes().length;
  if (a !== b || ia !== ib) ok = false;
  return { collection: n, "документів (оригінал)": a, "документів (копія)": b, "індексів": ia + " / " + ib, "збіг": a === b && ia === ib ? "так" : "НІ" };
});
console.table(rows);
const views = dst.getCollectionInfos({ type: "view" }).map(v => v.name).join(", ");
print("Представлення у копії: " + (views || "немає"));
print("Валідатор members у копії: " + (dst.getCollectionInfos({ name: "members" })[0].options.validator ? "є" : "немає"));
print(ok ? "ПЕРЕВІРКА ПРОЙДЕНА: резервна копія повна" : "ПОМИЛКА: дані копії не збігаються");
```

![alt text](image-37.png)

## 4.7 Порівняльний аналіз реляційного та документного підходів

### Методика

Порівняння зроблено на однакових даних спортклубу в обох СУБД (`scripts/compare.sh`):

- **PostgreSQL** — схема з лабораторної №4 (`members`, `memberships`, `member_memberships`, `trainers`, `training_sessions`, `attendance`), дані генеруються `generate_series` (`compare/pg_seed.sql`);
- **MongoDB** — документна модель у базі `sportsclub_cmp` (`compare/mongo_seed.js`): абонементи вкладені в учасника (назва і ціна тарифу скопійовані — денормалізація), відвідування — масив `participants` у тренуванні, ім'я тренера скопійоване в тренування;
- обсяг: 20 000 учасників, 40 001 абонемент, 3 000 тренувань, 74 940 відвідувань. Дані генеруються тими самими формулами від номера рядка.

Кожна операція виконується 50 разів, береться середній час. PostgreSQL вимірюється на сервері (цикл `EXECUTE` у PL/pgSQL), MongoDB — з клієнта `mongosh`, тому додатково виміряно порожній запит (RTT) і віднято його від часу MongoDB.

```sql
-- Порівняльний аналіз (крок 20): замір часу типових операцій спортклубу в PostgreSQL.
-- Кожен запит виконується 50 разів на сервері (EXECUTE у циклі), результат — середній час, мс.
\set ON_ERROR_STOP on
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION pg_temp.bench(q text, n int DEFAULT 50) RETURNS numeric AS $$
DECLARE t0 timestamptz; i int;
BEGIN
  EXECUTE q;                                    -- прогрів
  t0 := clock_timestamp();
  FOR i IN 1..n LOOP EXECUTE q; END LOOP;
  RETURN round((extract(epoch FROM clock_timestamp() - t0) * 1000 / n)::numeric, 3);
END $$ LANGUAGE plpgsql;

-- Реєстрація учасника з двома абонементами: 3 INSERT в одній транзакції, COMMIT після кожного учасника
CREATE OR REPLACE PROCEDURE pg_temp.register_members(n int) AS $$
DECLARE i int; mid int;
BEGIN
  FOR i IN 1..n LOOP
    INSERT INTO members (first_name, last_name, birth_date, phone, email)
    VALUES ('Новий', 'Учасник', DATE '2000-01-01', '09' || lpad(i::text, 8, '0'), 'new' || i || '@club.ua')
    RETURNING member_id INTO mid;
    INSERT INTO member_memberships (member_id, membership_id, start_date, end_date) VALUES
      (mid, 1, DATE '2026-12-01', DATE '2027-01-01'), (mid, 9, DATE '2027-01-01', DATE '2027-02-01');
    COMMIT;
  END LOOP;
END $$ LANGUAGE plpgsql;

CREATE TEMP TABLE results (id text, operation text, ms numeric);

INSERT INTO results VALUES
('RTT', 'Порожній запит (накладні витрати виміру)', pg_temp.bench('SELECT 1')),
('Q1', 'Картка учасника з абонементами', pg_temp.bench($q$
  SELECT m.member_id, m.first_name, m.last_name, ms.membership_name, ms.price, mm.start_date, mm.end_date
  FROM members m
  JOIN member_memberships mm ON mm.member_id = m.member_id
  JOIN memberships ms        ON ms.membership_id = mm.membership_id
  WHERE m.member_id = 12345 $q$)),
('Q2', 'Виручка за типами абонементів', pg_temp.bench($q$
  SELECT ms.membership_name, count(*) AS sold, sum(ms.price) AS revenue
  FROM member_memberships mm JOIN memberships ms ON ms.membership_id = mm.membership_id
  GROUP BY ms.membership_name ORDER BY revenue DESC $q$)),
('Q3', 'Топ-5 тренерів за відвідуваннями (жовтень 2026)', pg_temp.bench($q$
  SELECT t.trainer_id, t.first_name || ' ' || t.last_name AS trainer, count(a.attendance_id) AS visits
  FROM training_sessions ts
  JOIN trainers t   ON t.trainer_id = ts.trainer_id
  JOIN attendance a ON a.session_id = ts.session_id
  WHERE ts.session_date BETWEEN '2026-10-01' AND '2026-10-31'
  GROUP BY t.trainer_id ORDER BY visits DESC LIMIT 5 $q$)),
('Q4', 'Список учасників тренування', pg_temp.bench($q$
  SELECT m.first_name, m.last_name, m.phone
  FROM attendance a JOIN members m ON m.member_id = a.member_id
  WHERE a.session_id = 1500 $q$)),
('Q5', 'Історія відвідувань учасника', pg_temp.bench($q$
  SELECT ts.session_date, ts.session_name, t.last_name
  FROM attendance a
  JOIN training_sessions ts ON ts.session_id = a.session_id
  JOIN trainers t ON t.trainer_id = ts.trainer_id
  WHERE a.member_id = 777 ORDER BY ts.session_date $q$));

-- W1: 200 реєстрацій (у циклі з COMMIT), середній час на одного учасника
DO $$ BEGIN END $$;
SELECT clock_timestamp() AS w_start \gset
CALL pg_temp.register_members(200);
INSERT INTO results SELECT 'W1', 'Реєстрація учасника + 2 абонементи (запис)',
  round((extract(epoch FROM clock_timestamp() - :'w_start'::timestamptz) * 1000 / 200)::numeric, 3);
DELETE FROM members WHERE email LIKE 'new%@club.ua';   -- абонементи видаляються каскадно

-- Обсяг даних разом з індексами
INSERT INTO results SELECT 'SIZE', 'Обсяг даних з індексами, МБ',
  round(sum(pg_total_relation_size(c))::numeric / 1024 / 1024, 2)
FROM unnest(ARRAY['members', 'memberships', 'member_memberships', 'trainers', 'training_sessions', 'attendance']::regclass[]) AS c;

SELECT id AS "№", operation AS "операція", ms AS "PostgreSQL, мс / МБ" FROM results
ORDER BY CASE WHEN id = 'RTT' THEN 0 WHEN id = 'SIZE' THEN 9 ELSE 1 END, id;

-- Результати для зведеної таблиці (читає mongo_bench.js)
\t on
\a
\o /results/pg_results.json
SELECT json_object_agg(id, ms) FROM results;
\o
```

```javascript
// Порівняльний аналіз (крок 20): ті самі операції в MongoDB (база sportsclub_cmp) + зведена таблиця з PostgreSQL.
const cmp = db.getSiblingDB("sportsclub_cmp");
const RUNS = 50;
function bench(fn, n) {
  n = n || RUNS;
  fn();
  const t0 = Date.now();
  for (let i = 0; i < n; i++) fn();
  return +((Date.now() - t0) / n).toFixed(3);
}

const ops = [
  ["RTT", "Порожній запит (накладні витрати виміру)", "ping: шлях клієнт mongosh → сервер → клієнт",
   () => cmp.runCommand({ ping: 1 })],
  ["Q1", "Картка учасника з абонементами", "findOne за _id (абонементи вкладені)",
   () => cmp.members.findOne({ _id: 12345 })],
  ["Q2", "Виручка за типами абонементів", "$unwind + $group",
   () => cmp.members.aggregate([
     { $unwind: "$memberships" },
     { $group: { _id: "$memberships.plan", sold: { $sum: 1 }, revenue: { $sum: "$memberships.price" } } },
     { $sort: { revenue: -1 } }]).toArray()],
  ["Q3", "Топ-5 тренерів за відвідуваннями (жовтень 2026)", "$match + $group за розміром масиву",
   () => cmp.sessions.aggregate([
     { $match: { date: { $gte: ISODate("2026-10-01"), $lte: ISODate("2026-10-31") } } },
     { $group: { _id: "$trainer_id", trainer: { $first: "$trainer_name" }, visits: { $sum: { $size: "$participants" } } } },
     { $sort: { visits: -1 } }, { $limit: 5 }]).toArray()],
  ["Q4", "Список учасників тренування", "$match + $lookup members",
   () => cmp.sessions.aggregate([
     { $match: { _id: 1500 } },
     { $lookup: { from: "members", localField: "participants", foreignField: "_id", as: "m" } },
     { $project: { "m.first_name": 1, "m.last_name": 1, "m.phone": 1 } }]).toArray()],
  ["Q5", "Історія відвідувань учасника", "find за multikey-індексом participants",
   () => cmp.sessions.find({ participants: 777 }, { date: 1, name: 1, trainer_name: 1 }).sort({ date: 1 }).toArray()]
];

const results = {};
const rows = ops.map(([id, op, how, fn]) => { results[id] = bench(fn); return { "№": id, "операція": op, "як у MongoDB": how, "MongoDB, мс": results[id] }; });

// W1: 200 реєстрацій — один insertOne з вкладеними абонементами (writeConcern majority за замовчуванням у наборі реплік)
let k = 0;
const t0 = Date.now();
for (let i = 1; i <= 200; i++) {
  cmp.members.insertOne({ _id: 100000 + i, first_name: "Новий", last_name: "Учасник", birth_date: ISODate("2000-01-01"),
    phone: "09" + String(i).padStart(8, "0"), email: "new" + i + "@club.ua", registration_date: new Date(),
    memberships: [{ plan: "Місячний", months: 1, price: 800, start: ISODate("2026-12-01"), end: ISODate("2027-01-01") },
                  { plan: "Студентський", months: 1, price: 600, start: ISODate("2027-01-01"), end: ISODate("2027-02-01") }] });
}
results.W1 = +((Date.now() - t0) / 200).toFixed(3);
cmp.members.deleteMany({ _id: { $gt: 100000 } });
rows.push({ "№": "W1", "операція": "Реєстрація учасника + 2 абонементи (запис)", "як у MongoDB": "1 insertOne", "MongoDB, мс": results.W1 });

db.adminCommand({ fsync: 1 });   // скинути дані на диск, щоб storageSize був реальним
const size = ["members", "trainers", "sessions"].reduce((s, c) => s + cmp[c].totalSize(), 0);
results.SIZE = +(size / 1024 / 1024).toFixed(2);
rows.push({ "№": "SIZE", "операція": "Обсяг даних з індексами, МБ", "як у MongoDB": "storageSize + indexSize (WiredTiger, стиснення)", "MongoDB, мс": results.SIZE });

print("\nMongoDB (sportsclub_cmp):");
console.table(rows);

// Зведена таблиця, якщо pg_bench.sql уже записав свої результати
const fs = require("fs");
if (fs.existsSync("/results/pg_results.json")) {
  const pg = JSON.parse(fs.readFileSync("/results/pg_results.json", "utf8").replace(/^﻿/, "").trim());
  print("\nЗведена таблиця PostgreSQL vs MongoDB:");
  // PostgreSQL міряється на сервері (цикл EXECUTE), MongoDB — з клієнта mongosh, тому від часу MongoDB
  // віднімаємо накладні витрати порожнього запиту (RTT): так порівнюється саме робота СУБД.
  const rtt = results.RTT;
  console.table(rows.filter(r => r["№"] !== "RTT").map(r => {
    const id = r["№"], p = Number(pg[id]), m = r["MongoDB, мс"];
    const net = id === "SIZE" ? m : +Math.max(m - rtt, 0.001).toFixed(3);
    return { "№": id, "операція": r["операція"], "PostgreSQL": p, "MongoDB (виміряно)": m, "MongoDB без RTT": net,
             "результат": id === "SIZE" ? (net < p ? "MongoDB менше ×" : "PostgreSQL менше ×") + (Math.max(p, net) / Math.min(p, net)).toFixed(1)
                                        : (p < net ? "PostgreSQL швидше ×" : "MongoDB швидше ×") + (Math.max(p, net) / Math.min(p, net)).toFixed(1) };
  }));
  fs.writeFileSync("/results/comparison.json", JSON.stringify({ postgres: pg, mongodb: results }, null, 2));
  print("Збережено: results/comparison.json");
}
```

![alt text](image-38.png)

### Результати

| № | Операція | Реляційний підхід | Документний підхід | PostgreSQL, мс | MongoDB без RTT, мс | Результат |
|---|---|---|---|---|---|---|
| Q1 | Картка учасника з абонементами | 2 JOIN | `findOne` за `_id` | 0.124 | 0.08 | MongoDB ×1.6 |
| Q2 | Виручка за типами абонементів (по всій базі) | JOIN + GROUP BY | `$unwind` + `$group` | 6.5 | 31.8 | PostgreSQL ×4.9 |
| Q3 | Топ-5 тренерів за відвідуваннями за жовтень | 2 JOIN + GROUP BY | `$match` + `$group` по `$size` | 0.57 | 0.76 | PostgreSQL ×1.3 |
| Q4 | Список учасників тренування | JOIN | `$lookup` | 0.11 | 0.22 | PostgreSQL ×1.9 |
| Q5 | Історія відвідувань учасника | 2 JOIN | `find` за multikey-індексом | 0.16 | 0.14 | MongoDB ×1.2 |
| W1 | Реєстрація учасника + 2 абонементи | 3 INSERT у транзакції | 1 `insertOne` | 8.1 | 14.8 | PostgreSQL ×1.8 |
| SIZE | Обсяг даних з індексами | 16.6 МБ | 3.5 МБ | — | — | MongoDB менше ×4.8 |

Точні значення залежать від комп'ютера і відрізняються між запусками, але співвідношення зберігаються.

### Аналіз

- **Читання «цілого об'єкта» (Q1, Q5)** — сильна сторона документної моделі: картка учасника з усіма абонементами — це один документ, який читається за `_id` без жодного JOIN. PostgreSQL збирає ту саму картку з трьох таблиць.
- **Аналітика по всій базі (Q2)** — PostgreSQL швидший майже в 5 разів. Щоб порахувати виручку, MongoDB розгортає (`$unwind`) масиви абонементів 20 000 документів. Реляційна таблиця `member_memberships` уже «плоска», а оптимізатор PostgreSQL добре виконує хеш-з'єднання й агрегацію.
- **Зв'язки «багато-до-багатьох» (Q3, Q4)** — у документній моделі доводиться обирати, з якого боку зберігати зв'язок. Відвідування вкладено в тренування, тому список учасників потребує `$lookup`, який повільніший за JOIN PostgreSQL. Q3 обидві СУБД виконують приблизно однаково.
- **Запис (W1)** — у MongoDB це один документ замість трьох рядків. Проте в наборі реплік підтвердження чекає запису на більшість вузлів (`w: "majority"`), а PostgreSQL працює на одному сервері, тому запис у MongoDB повільніший. Платою за надійність стає мережева затримка реплікації.
- **Обсяг** — WiredTiger стискає дані (snappy) та індекси (prefix compression), тому MongoDB займає в 4,8 раза менше місця. Водночас денормалізація дублює назви тарифів і імена тренерів у кожному документі.
- **Цілісність** — PostgreSQL гарантує зв'язки зовнішніми ключами (`ON DELETE CASCADE`). У MongoDB видалення учасника не прибере його id з масивів `participants`, а зміна імені тренера вимагає оновлення всіх його тренувань — за це відповідає застосунок.

### Порівняльна таблиця підходів

| Аспект | Реляційний підхід (PostgreSQL) | Документний підхід (MongoDB) |
|---|---|---|
| Структура | 6 таблиць, 3НФ, зв'язки через FK | 3 колекції, абонементи й відвідування вкладені |
| Нормалізація | дані не дублюються | денормалізація: назва тарифу, ім'я тренера скопійовані |
| Запити | JOIN; складна аналітика пишеться коротким SQL | читання документа без JOIN; аналітика — конвеєр `$unwind`/`$group`/`$lookup` |
| Гнучкість схеми | зміна структури потребує `ALTER TABLE` і міграцій | документи з різними полями в одній колекції; контроль — JSON Schema за бажанням |
| Цілісність | FK, CHECK, каскадні дії, тригери | валідатор схеми; посилальна цілісність — на рівні застосунку |
| Транзакції | ACID для будь-яких операцій | атомарність одного документа «безкоштовно»; багатодокументні транзакції — лише в наборі реплік |
| Масштабування | переважно вертикальне, репліки для читання | вбудовані набори реплік з автоматичним failover, шардинг |
| Читання агрегату | повільніше (JOIN) | швидше (один документ) |
| Аналітика по всій базі | швидше | повільніше через `$unwind` |
| Обсяг на диску | більший | менший завдяки стисненню WiredTiger |

### Висновок щодо спортивного клубу

Для **ядра системи** (облік учасників, оплати абонементів, розклад, звітність для бухгалтерії) доцільніший реляційний підхід: важливі цілісність зв'язків, транзакції з грошима і швидка аналітика по всій базі. Документний підхід виграє там, де дані читаються «цілим об'єктом» або мають змінну структуру: картка учасника в мобільному застосунку, журнал відвідувань і телеметрія тренажерів, історія змін, геопошук найближчої філії. Оптимальне рішення для клубу — **гібридне**: PostgreSQL як основна БД, MongoDB для журналів, профілів і пошуку.

---

# 5. Висновки

У лабораторній роботі виконано всі завдання рівнів 1–3 на прикладі бази даних спортивного клубу.

1. **Модель даних.** База `sportsclub` у MongoDB містить три основні колекції з вкладеними документами й масивами. Сім таблиць лабораторної №4 перетворились на три колекції, і картку учасника з абонементами можна прочитати одним запитом без JOIN.
2. **CRUD та запити.** Виконано вставку, пошук з операторами порівняння і логічними операторами, оновлення (включно з позиційним оператором `$`, операціями з масивами та конвеєром оновлення), видалення за умовами, складні запити з `$and`, `$or`, `$in`, `$regex`, `$elemMatch`.
3. **Індекси.** На 300 000 документів індекси прискорили запити в 9–134 рази: замість COLLSCAN усіх документів читаються лише потрібні. Порядок полів складеного індексу за правилом ESR зменшив кількість переглянутих ключів з 3 232 до 118 і прибрав сортування в пам'яті. Покривний запит взагалі не читає документів.
4. **Агрегації, `$lookup`, представлення** дозволяють будувати звіти (виручка, завантаженість, статистика тренерів) і зберегти часто використовувані запити як views.
5. **Рівень 3.** JSON Schema не допускає некоректних даних з поясненням причини. Геоіндекси знаходять найближчі філії, TTL-індекс сам видаляє прострочені перепустки. Версіонування на транзакціях зберігає історію змін тарифів і дає змогу відкотитися до будь-якої версії. Власний стемер і collation `uk` дали пошук з підтримкою української мови. Набір реплік пережив аварію первинного вузла без втрати даних. Резервне копіювання з ротацією перевіряється відновленням.
6. **Порівняння.** MongoDB швидша при читанні агрегату за ключем і займає менше місця, PostgreSQL — в аналітиці по всій базі, у з'єднаннях «багато-до-багатьох» та в простоті підтримки цілісності. Вибір підходу залежить від того, як дані читаються.

---

# 6. Відповіді на контрольні запитання

**1. Основні відмінності між реляційними та документо-орієнтованими БД. Коли доцільно використовувати кожен підхід?**
Реляційна БД зберігає дані в таблицях з фіксованою схемою, зв'язки задаються зовнішніми ключами, а дані збираються запитом із JOIN. Документна БД зберігає самодостатні документи (JSON/BSON) з вкладеними об'єктами та масивами і гнучкою схемою. Реляційний підхід доцільний, коли важливі цілісність, складні зв'язки, транзакції й аналітика (облік, фінанси). Документний — коли дані читаються «цілим об'єктом», структура часто змінюється, потрібне горизонтальне масштабування (каталоги, профілі, журнали, IoT).

**2. Що таке BSON і чим він відрізняється від JSON?**
BSON (Binary JSON) — двійковий формат, у якому MongoDB зберігає документи і передає їх мережею. На відміну від текстового JSON, він має більше типів (`Date`, `ObjectId`, `Int32`/`Int64`/`Double`/`Decimal128`, `BinData`, `Timestamp`), зберігає довжини полів і документів, тому його швидко розбирати й обходити без повного парсингу. Тип `Date` дозволяє порівнювати дати і будувати на них TTL-індекси, а `Decimal128` — точно зберігати гроші.

**3. Денормалізація в NoSQL: переваги й недоліки.**
Денормалізація — навмисне дублювання або вкладення даних, щоб читати їх без з'єднань (наприклад, назва й ціна тарифу всередині абонемента учасника). Переваги: один запит замість кількох JOIN, атомарний запис цілого агрегату, проста модель для застосунку. Недоліки: дублювання займає місце, при зміні оригіналу (ім'я тренера) треба оновлювати всі копії, можлива неузгодженість, документ має обмеження 16 МБ, а аналітика «поперек» вкладених масивів потребує `$unwind`.

**4. Як працює агрегаційний pipeline?**
Документи колекції проходять послідовність етапів, і вихід кожного етапу стає входом наступного. Основні етапи: `$match` (фільтр, бажано на початку, щоб використати індекс), `$project`/`$addFields` (формування полів), `$unwind` (розгортання масиву), `$group` (групування з `$sum`, `$avg`, `$push`…), `$sort`, `$limit`/`$skip`, `$lookup` (об'єднання з іншою колекцією), `$bucket`, `$facet`, `$geoNear`, `$out`/`$merge` (запис результату).

**5. Індекси в MongoDB, вплив на продуктивність, типи.**
Індекс — B-дерево з відсортованими значеннями полів і посиланнями на документи. Він дозволяє замінити повне сканування (COLLSCAN) пошуком по індексу (IXSCAN) і віддавати результат уже відсортованим. Ціна індексу — додаткове місце і повільніший запис. Типи: одиночний, складений, multikey (масиви), текстовий, геопросторові (`2dsphere`, `2d`), хешований (для шардингу), wildcard, унікальний, частковий, розріджений (sparse), TTL.

**6. Різниця між `updateOne`, `updateMany` і `replaceOne`.**
`updateOne` змінює перший документ, що відповідає фільтру, операторами оновлення (`$set`, `$inc`, `$push`…). Решта полів не змінюється. `updateMany` робить те саме для всіх документів, що відповідають фільтру (наприклад, підвищення зарплати всім тренерам зі стажем ≥ 10 років). `replaceOne` повністю замінює документ новим (крім `_id`), і поля, яких немає в новому документі, зникають. Його використовують, коли застосунок має повну нову версію об'єкта.

**7. Що таке валідація схеми і як вона реалізується через JSON Schema?**
Валідація схеми — перевірка документів сервером під час вставки й оновлення. Правила задаються оператором `$jsonSchema` у параметрі `validator` при `createCollection` або `collMod`: `required`, `bsonType`, `minimum`/`maximum`, `minLength`/`maxLength`, `pattern`, `enum`, `items` для масивів, вкладені `properties`. `validationLevel` (`strict`/`moderate`) визначає, які документи перевіряються, а `validationAction` (`error`/`warn`) — чи відхиляти порушення, чи лише логувати їх.

**8. Як реалізувати зв'язки між документами?**
Два підходи. **Вбудовування** (embedding) — пов'язані дані всередині документа, як абонементи в учаснику. Читання швидке й атомарне, але документ росте, а дані можуть дублюватися. Підходить для «один-до-кількох», коли дочірні дані читаються разом з батьківськими. **Посилання** (referencing) — зберігається `_id` іншого документа, як `trainer_id` у тренуванні або масив `participants`. Дані не дублюються, але для об'єднання потрібен `$lookup` або другий запит. Підходить для «багато-до-багатьох» і великих або незалежних сутностей.

**9. Що таке текстовий індекс і як він використовується?**
Текстовий індекс розбиває рядкові поля на слова (токени), відкидає стоп-слова і зводить слова до основи для підтримуваних мов. Пошук виконується оператором `$text: { $search: "..." }` з підтримкою кількох слів (АБО), точних фраз у лапках і виключення слів мінусом. Релевантність повертає `{ $meta: "textScore" }`, полям можна задати ваги. На колекцію — один text-індекс. Українська мова не підтримується, тому для неї використано `default_language: "none"` і власний стемер.

**10. Стратегії масштабування MongoDB. Шардинг і реплікація.**
**Реплікація** — набір реплік: один PRIMARY приймає записи, SECONDARY копіюють їх з oplog. При аварії PRIMARY решта автоматично обирає новий (failover), читання можна розподіляти на SECONDARY. Реплікація дає відмовостійкість, але не збільшує ємність запису. **Шардинг** — горизонтальне масштабування: колекція ділиться за ключем шардингу на частини (chunks), які зберігаються на різних шардах. Кожен шард — окремий набір реплік, маршрутизатор `mongos` спрямовує запити на потрібні шарди, сервери конфігурації зберігають метадані. Вертикальне масштабування — збільшення ресурсів одного сервера.

---

# Додаток: структура та відтворення

```
lab06-mongodb/
├── docker-compose.yml        # mongo1..3 (набір реплік rs0), mongo-init, PostgreSQL 17
├── replica/init_replica.js   # ініціалізація rs0
├── lab06/                    # кроки лабораторної 01 … 19 (mongosh)
│   ├── lib/                  # common.js, versioning.js, uk_search.js
│   ├── replication/          # демонстрація реплікації
│   └── backup/               # перевірка відновлення
├── compare/                  # порівняння PostgreSQL / MongoDB
├── postgres/                 # схема таблиць з лаби 4 (ініціалізація PostgreSQL)
├── scripts/                  # run_all, replication, backup, compare (.sh та .ps1)
├── backups/, results/        # резервні копії та результати порівняння
├── docs/                     # report.md, SCREENSHOTS.md, screenshots/
└── tools/build_report.py     # збирає report.md із шаблону та файлів скриптів
```

```bash
docker compose up -d
bash scripts/run_all.sh            # або .\scripts\run_all.ps1
bash scripts/replication.sh
bash scripts/backup.sh
bash scripts/compare.sh
```
