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
