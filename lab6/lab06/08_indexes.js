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
