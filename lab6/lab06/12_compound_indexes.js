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
