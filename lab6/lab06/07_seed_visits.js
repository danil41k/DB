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
