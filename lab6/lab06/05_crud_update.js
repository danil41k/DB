// Крок 5.3. CRUD — Update: оновлення полів документів
load("/lab06/lib/common.js");

title("Крок 5.3. Оновлення документів");

step("1. updateOne + $set: новий email і телефон учасника 2 (вкладений документ contact)");
res(db.members.updateOne({ _id: 2 }, { $set: { "contact.email": "oleg.savchuk@ukr.net", "contact.phone": "0502222200" } }));
tbl(db.members.find({ _id: 2 }, { last_name: 1, contact: 1 }), ["_id", "last_name", "contact.phone", "contact.email"]);

step("2. updateMany з конвеєром оновлення ($multiply + $round): підвищення зарплати на 10 % тренерам зі стажем від 10 років");
tbl(db.trainers.find({ experience_years: { $gte: 10 } }, { last_name: 1, experience_years: 1, salary: 1 }));
res(db.trainers.updateMany({ experience_years: { $gte: 10 } }, [{ $set: { salary: { $round: [{ $multiply: ["$salary", 1.1] }, 0] } } }]));
tbl(db.trainers.find({ experience_years: { $gte: 10 } }, { last_name: 1, experience_years: 1, salary: 1 }));

step("3. $inc + $currentDate: учасник 10 відвідав тренування");
res(db.members.updateOne({ _id: 10 }, { $inc: { visits_count: 1 }, $currentDate: { last_visit: true } }));
tbl(db.members.find({ _id: 10 }, { last_name: 1, visits_count: 1, last_visit: 1 }));

step("4. $push: запис учасника 9 на тренування 6; $addToSet не створює дубліката");
db.sessions.updateOne({ _id: 6 }, { $push: { participants: 9 } });
db.sessions.updateOne({ _id: 6 }, { $addToSet: { participants: 9 } });
tbl(db.sessions.find({ _id: 6 }, { title: 1, participants: 1 }));

step("5. Позиційний оператор $: продовження активного абонемента учасника 2 на місяць");
res(db.members.updateOne(
  { _id: 2, "memberships.status": "активний" },
  { $set: { "memberships.$.end": ISODate("2027-01-01"), "memberships.$.extended": true } }));
printjson(db.members.findOne({ _id: 2 }, { _id: 0, memberships: 1 }));

step("6. $pull + $unset: видалення сертифіката та поля social у тренера 10");
db.trainers.updateOne({ _id: 10 }, { $pull: { certificates: { name: "Personal Trainer" } }, $unset: { social: "" } });
printjson(db.trainers.findOne({ _id: 10 }, { _id: 0, last_name: 1, certificates: 1, social: 1 }));

step("7. upsert: оновлення або створення філії B4");
res(db.branches.updateOne(
  { _id: "B4" },
  { $set: { name: "Північний", address: "вул. Карпенка-Карого, 7", location: { type: "Point", coordinates: [25.3330, 50.7700] },
            halls: ["Тренажерний"], open: "08:00", close: "22:00" } },
  { upsert: true }));

step("8. replaceOne: повна заміна документа тренування 12 (поля, яких немає в новому документі, зникають)");
res(db.sessions.replaceOne({ _id: 12 }, {
  title: "Йога вихідного дня (оновлено)", type: "групове", level: "початковий", trainer_id: 3, branch: "B2",
  hall: { name: "Зал йоги", floor: 1 }, date: ISODate("2026-12-06"), start: "10:00", end: "11:00",
  max_participants: 14, price: 0, participants: [3], tags: ["йога"], description: "Йога і дихальні практики для всіх рівнів."
}));
tbl(db.sessions.find({ _id: 12 }, { title: 1, trainer_id: 1, start: 1, max_participants: 1 }));
