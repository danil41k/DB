// Допоміжні функції для гарного виводу результатів у консолі mongosh.
// Підключається в кожному скрипті: load("/lab06/lib/common.js")

// Після перезапуску контейнерів mongo1 спочатку стає SECONDARY і лише через кілька секунд
// повертає собі роль PRIMARY (priority 2). Скрипти на mongo1 чекають цього, щоб запис не падав.
(function waitForPrimary() {
  try {
    if (!String(db.hello().me || "").startsWith("mongo1")) return;
    for (let i = 0; i < 60 && !db.hello().isWritablePrimary; i++) sleep(1000);
  } catch (e) { /* не набір реплік — нічого не чекаємо */ }
})();

function title(text) {
  print("\n" + "=".repeat(78));
  print(" " + text);
  print("=".repeat(78));
}

function step(text) {
  print("\n--- " + text + " ---");
}

// Дата у вигляді РРРР-ММ-ДД (для таблиць)
function d(value) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value;
}

// Перетворює значення документа на короткий рядок для console.table
function cell(v) {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return d(v);
  if (Array.isArray(v)) return v.map(cell).join(", ");
  if (typeof v === "object" && v._bsontype === "ObjectId") return v.toString().slice(-6);
  if (typeof v === "object" && ["Long", "Int32", "Double", "Decimal128"].includes(v._bsontype)) return Number(v);
  if (typeof v === "object" && v._bsontype) return v.toString();
  if (typeof v === "number" && !Number.isInteger(v)) return +v.toFixed(2);
  if (typeof v === "object") return JSON.stringify(v);
  return v;
}

// Таблиця з масиву документів; cols — список полів (можна з крапками: "contact.phone")
function tbl(docs, cols) {
  docs = Array.isArray(docs) ? docs : docs.toArray();
  if (docs.length === 0) { print("(порожньо)"); return; }
  // шлях з крапками; якщо по дорозі масив — беремо поле з кожного його елемента
  const get = (doc, path) => path.split(".").reduce(
    (o, k) => (o == null ? undefined : Array.isArray(o) ? o.map(x => (x == null ? x : x[k])) : o[k]), doc);
  cols = cols || Object.keys(docs[0]);
  console.table(docs.map(doc => {
    const row = {};
    cols.forEach(c => { row[c] = cell(get(doc, c)); });
    return row;
  }));
}

// Коротка статистика плану виконання запиту (explain "executionStats")
function planStats(explain) {
  const s = explain.executionStats;
  const stages = [];
  (function walk(p) {
    if (!p) return;
    stages.push(p.stage + (p.indexName ? "(" + p.indexName + ")" : ""));
    walk(p.inputStage);
    (p.inputStages || []).forEach(walk);
  })(explain.queryPlanner.winningPlan.queryPlan || explain.queryPlanner.winningPlan);
  return {
    plan: stages.join(" <- "),
    returned: s.nReturned,
    keysExamined: s.totalKeysExamined,
    docsExamined: s.totalDocsExamined,
    ms: s.executionTimeMillis
  };
}

// Середній час виконання функції у мілісекундах (runs повторів, перший — прогрів)
function avgMs(fn, runs) {
  runs = runs || 10;
  fn();
  const t0 = Date.now();
  for (let i = 0; i < runs; i++) fn();
  return +((Date.now() - t0) / runs).toFixed(2);
}

// Детермінований генератор псевдовипадкових чисел (однакові дані при кожному запуску)
function makeRandom(seed) {
  let x = seed >>> 0;
  return function () {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

// Результат операції запису одним рядком
function res(r) {
  const o = Object.assign({}, r);
  delete o.acknowledged;
  print("→ " + JSON.stringify(o));
}
