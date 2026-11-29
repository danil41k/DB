// Рівень 2, крок 12. Об'єднання колекцій оператором $lookup (аналог JOIN)
load("/lab06/lib/common.js");

title("Крок 12. $lookup");

step("1. Простий $lookup (LEFT JOIN): тренування + ім'я тренера");
tbl(db.sessions.aggregate([
  { $lookup: { from: "trainers", localField: "trainer_id", foreignField: "_id", as: "trainer" } },
  { $unwind: "$trainer" },
  { $project: { _id: 0, date: 1, title: 1, trainer: { $concat: ["$trainer.first_name", " ", "$trainer.last_name"] } } },
  { $sort: { date: 1 } }
]));

step("2. $lookup по масиву: список учасників кожного тренування (participants → members)");
tbl(db.sessions.aggregate([
  { $match: { type: "групове", "participants.0": { $exists: true } } },
  { $lookup: { from: "members", localField: "participants", foreignField: "_id", as: "people" } },
  { $project: { _id: 0, title: 1, count: { $size: "$people" }, members: "$people.last_name" } },
  { $sort: { count: -1 } },
  { $limit: 6 }
]));

step("3. $lookup з pipeline і let: для кожного учасника — кількість занять і тренери, у яких він займався");
tbl(db.members.aggregate([
  { $lookup: {
      from: "sessions",
      let: { mid: "$_id" },
      pipeline: [
        { $match: { $expr: { $in: ["$$mid", "$participants"] } } },
        { $lookup: { from: "trainers", localField: "trainer_id", foreignField: "_id", as: "t" } },
        { $project: { _id: 0, trainer: { $first: "$t.last_name" } } }
      ],
      as: "attended" } },
  { $project: { _id: 0, member: { $concat: ["$first_name", " ", "$last_name"] }, sessions: { $size: "$attended" },
                trainers: { $setUnion: ["$attended.trainer", []] } } },
  { $sort: { sessions: -1, member: 1 } }
]));

step("4. Ланцюжок $lookup: тренер → філія → кількість його тренувань і зароблено з платних занять");
tbl(db.trainers.aggregate([
  { $lookup: { from: "branches", localField: "branch", foreignField: "_id", as: "br" } },
  { $lookup: { from: "sessions", localField: "_id", foreignField: "trainer_id", as: "ss" } },
  { $project: { _id: 0, trainer: "$last_name", branch: { $first: "$br.name" }, sessions: { $size: "$ss" },
                income: { $sum: { $map: { input: "$ss", as: "s", in: { $multiply: ["$$s.price", { $size: "$$s.participants" }] } } } } } },
  { $sort: { income: -1 } }
]));

step("5. Anti-join: тренери, у яких ще немає жодного тренування в розкладі");
tbl(db.trainers.aggregate([
  { $lookup: { from: "sessions", localField: "_id", foreignField: "trainer_id", as: "s" } },
  { $match: { s: { $size: 0 } } },
  { $project: { first_name: 1, last_name: 1, specializations: 1 } }
]));
