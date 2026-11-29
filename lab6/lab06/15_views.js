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
