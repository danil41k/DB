// Рівень 2, крок 9. Агрегаційні запити (aggregation pipeline)
load("/lab06/lib/common.js");

title("Крок 9. Агрегації");

step("1. Підрахунок за категоріями: кількість проданих абонементів кожного типу та виручка");
tbl(db.members.aggregate([
  { $unwind: "$memberships" },
  { $group: { _id: "$memberships.plan", sold: { $sum: 1 }, revenue: { $sum: "$memberships.price" } } },
  { $sort: { revenue: -1 } },
  { $project: { _id: 0, plan: "$_id", sold: 1, revenue: 1 } }
]), ["plan", "sold", "revenue"]);

step("2. Середні значення: середня зарплата, стаж і рейтинг тренерів за спеціалізацією");
tbl(db.trainers.aggregate([
  { $unwind: "$specializations" },
  { $group: { _id: "$specializations", trainers: { $sum: 1 }, avg_salary: { $avg: "$salary" },
              avg_experience: { $avg: "$experience_years" }, avg_rating: { $avg: "$rating" } } },
  { $match: { trainers: { $gte: 2 } } },
  { $sort: { avg_salary: -1 } },
  { $project: { _id: 0, specialization: "$_id", trainers: 1, avg_salary: { $round: ["$avg_salary", 0] },
                avg_experience: { $round: ["$avg_experience", 1] }, avg_rating: { $round: ["$avg_rating", 2] } } }
]), ["specialization", "trainers", "avg_salary", "avg_experience", "avg_rating"]);

step("3. Групування та сортування: завантаженість тренувань за філією (заповненість, %)");
tbl(db.sessions.aggregate([
  { $group: { _id: "$branch", sessions: { $sum: 1 }, places: { $sum: "$max_participants" },
              booked: { $sum: { $size: "$participants" } } } },
  { $addFields: { fill_pct: { $round: [{ $multiply: [{ $divide: ["$booked", "$places"] }, 100] }, 1] } } },
  { $lookup: { from: "branches", localField: "_id", foreignField: "_id", as: "b" } },
  { $project: { _id: 0, branch: { $concat: ["$_id", " ", { $first: "$b.name" }] }, sessions: 1, places: 1, booked: 1, fill_pct: 1 } },
  { $sort: { fill_pct: -1 } }
]), ["branch", "sessions", "places", "booked", "fill_pct"]);

step("4. Середній вік учасників за статтю ($dateDiff)");
tbl(db.members.aggregate([
  { $group: { _id: "$gender", members: { $sum: 1 },
              avg_age: { $avg: { $dateDiff: { startDate: "$birth_date", endDate: ISODate("2026-11-29"), unit: "year" } } } } },
  { $project: { _id: 0, gender: { $cond: [{ $eq: ["$_id", "ж"] }, "жінки", "чоловіки"] }, members: 1, avg_age: { $round: ["$avg_age", 1] } } }
]), ["gender", "members", "avg_age"]);

step("5. 300 000 відвідувань: кількість, середня тривалість і калорії за типом тренування");
tbl(db.visits.aggregate([
  { $group: { _id: "$session_type", visits: { $sum: 1 }, avg_min: { $avg: "$duration_min" }, avg_kcal: { $avg: "$calories" } } },
  { $sort: { visits: -1 } },
  { $project: { _id: 0, type: "$_id", visits: 1, avg_min: { $round: ["$avg_min", 1] }, avg_kcal: { $round: ["$avg_kcal", 0] } } }
]), ["type", "visits", "avg_min", "avg_kcal"]);

step("6. Відвідування по місяцях 2026 року з розбивкою за філіями ($dateToString + вкладене групування)");
tbl(db.visits.aggregate([
  { $match: { visit_date: { $gte: ISODate("2026-06-01"), $lt: ISODate("2026-12-01") } } },
  { $group: { _id: { month: { $dateToString: { format: "%Y-%m", date: "$visit_date" } }, branch: "$branch" }, n: { $sum: 1 } } },
  { $group: { _id: "$_id.month", total: { $sum: "$n" }, by_branch: { $push: { k: "$_id.branch", v: "$n" } } } },
  { $sort: { _id: 1 } },
  { $replaceWith: { $mergeObjects: [{ month: "$_id", total: "$total" }, { $arrayToObject: "$by_branch" }] } },
  { $project: { month: 1, total: 1, B1: 1, B2: 1, B3: 1 } }
]), ["month", "total", "B1", "B2", "B3"]);

step("7. $bucket: розподіл учасників за кількістю відвідувань");
tbl(db.members.aggregate([
  { $bucket: { groupBy: "$visits_count", boundaries: [0, 1, 20, 50, 1000], default: "інше",
               output: { members: { $sum: 1 }, names: { $push: "$last_name" } } } }
]));

step("8. $facet: кілька звітів за один прохід по тренерах");
printjson(db.trainers.aggregate([
  { $facet: {
      total: [{ $count: "trainers" }],
      by_branch: [{ $group: { _id: "$branch", n: { $sum: 1 } } }, { $sort: { _id: 1 } }],
      top3_salary: [{ $sort: { salary: -1 } }, { $limit: 3 }, { $project: { _id: 0, last_name: 1, salary: 1 } }]
  } }
]).toArray()[0]);
