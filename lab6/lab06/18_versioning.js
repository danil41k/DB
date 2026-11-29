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
