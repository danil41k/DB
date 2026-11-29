// Рівень 2, крок 8. Складні запити з $and, $or, $in, $regex (та $nin, $elemMatch, $all, $size)
load("/lab06/lib/common.js");

title("Крок 8. Складні запити");

step("1. $and + $or: учасники філій B1/B3, які мають АБО VIP-абонемент, АБО понад 50 відвідувань");
tbl(db.members.find({
  $and: [
    { home_branch: { $in: ["B1", "B3"] } },
    { $or: [{ "memberships.plan": { $regex: /^VIP/ } }, { visits_count: { $gt: 50 } }] }
  ]
}, { first_name: 1, last_name: 1, home_branch: 1, visits_count: 1, "memberships.plan": 1 }),
["_id", "first_name", "last_name", "home_branch", "visits_count", "memberships.plan"]);

step("2. $in та $nin: тренери-єдиноборці або силовики, крім філії B3");
tbl(db.trainers.find({
  specializations: { $in: ["Бокс", "Кікбоксинг", "Пауерліфтинг", "Важка атлетика"] },
  branch: { $nin: ["B3"] }
}, { last_name: 1, specializations: 1, branch: 1 }));

step("3. $regex: прізвища на «-ук» / «-юк» (без урахування регістру)");
tbl(db.members.find({ last_name: { $regex: "[ую]к$", $options: "i" } }, { first_name: 1, last_name: 1 }).sort({ last_name: 1 }));

step("4. $regex у вкладеному полі: email на gmail.com, логін починається з голосної");
tbl(db.members.find({ "contact.email": { $regex: /^[aeiou].*@gmail\.com$/i } }, { last_name: 1, "contact.email": 1 }),
    ["_id", "last_name", "contact.email"]);

step("5. $elemMatch: учасники з АКТИВНИМ абонементом дорожчим за 3000 грн (обидві умови для ОДНОГО елемента масиву)");
tbl(db.members.find({ memberships: { $elemMatch: { status: "активний", price: { $gt: 3000 } } } },
                    { last_name: 1, "memberships.plan": 1, "memberships.price": 1 }),
    ["_id", "last_name", "memberships.plan", "memberships.price"]);

step("6. $all + $size: тренування з тегами «персональне» І «пауерліфтинг»; тренування без учасників");
tbl(db.sessions.find({ tags: { $all: ["персональне", "пауерліфтинг"] } }, { title: 1, tags: 1 }));
tbl(db.sessions.find({ participants: { $size: 0 } }, { title: 1, participants: 1 }));

step("7. Комбінований запит: групові тренування у грудні АБО з вільними місцями ≥ 9 і рівнем «початковий»");
tbl(db.sessions.find({
  type: "групове",
  $or: [
    { date: { $gte: ISODate("2026-12-01"), $lt: ISODate("2027-01-01") } },
    { $and: [{ level: "початковий" }, { $expr: { $gte: [{ $subtract: ["$max_participants", { $size: "$participants" }] }, 9] } }] }
  ]
}, { title: 1, date: 1, max_participants: 1, participants: 1 }));

step("8. $or з $regex по кількох полях: усе, що стосується «йог» у назві або описі");
tbl(db.sessions.find({ $or: [{ title: /йог/i }, { description: /йог/i }] }, { title: 1, trainer_id: 1 }));
