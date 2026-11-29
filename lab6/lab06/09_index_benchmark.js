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
