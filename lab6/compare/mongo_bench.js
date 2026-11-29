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
