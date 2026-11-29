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
