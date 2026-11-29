// Крок 5.2. CRUD — Read: пошук з умовами рівності, порівняння та логічними операторами
load("/lab06/lib/common.js");

title("Крок 5.2. Пошук документів (find)");

step("1. Рівність: учасники філії B1");
tbl(db.members.find({ home_branch: "B1" }, { first_name: 1, last_name: 1, home_branch: 1 }));

step("2. Рівність у вкладеному документі: учасник за номером телефону");
tbl(db.members.find({ "contact.phone": "0503333333" }, { first_name: 1, last_name: 1, "contact.phone": 1 }),
    ["_id", "first_name", "last_name", "contact.phone"]);

step("3. Порівняння ($gte, $lt): тренери із зарплатою від 25 000 до 30 000 грн");
tbl(db.trainers.find({ salary: { $gte: 25000, $lt: 30000 } }, { last_name: 1, salary: 1 }).sort({ salary: -1 }));

step("4. Порівняння дат ($gt): учасники, зареєстровані після 01.04.2026");
tbl(db.members.find({ registration_date: { $gt: ISODate("2026-04-01") } },
                    { first_name: 1, last_name: 1, registration_date: 1 }).sort({ registration_date: 1 }));

step("5. Логічний $or: тренування просунутого рівня АБО платні понад 300 грн");
tbl(db.sessions.find({ $or: [{ level: "просунутий" }, { price: { $gt: 300 } }] },
                     { title: 1, level: 1, price: 1 }));

step("6. Логічний $and + $ne: жінки, що не з філії B2");
tbl(db.members.find({ $and: [{ gender: "ж" }, { home_branch: { $ne: "B2" } }] },
                    { first_name: 1, last_name: 1, home_branch: 1 }));

step("7. $not: тренери з рейтингом НЕ вище 4.5");
tbl(db.trainers.find({ rating: { $not: { $gt: 4.5 } } }, { last_name: 1, rating: 1 }));

step("8. Пошук у масиві: учасники, серед цілей яких є «гнучкість»");
tbl(db.members.find({ goals: "гнучкість" }, { first_name: 1, last_name: 1, goals: 1 }));

step("9. $exists: учасники без email");
tbl(db.members.find({ "contact.email": { $exists: false } }, { first_name: 1, last_name: 1, contact: 1 }));

step("10. Проєкція, сортування, skip/limit: 3 найдорожчі тренування (пропустивши перше)");
tbl(db.sessions.find({}, { _id: 0, title: 1, price: 1 }).sort({ price: -1 }).skip(1).limit(3));

step("11. findOne + countDocuments");
printjson(db.trainers.findOne({ last_name: "Шпак" }, { _id: 0, first_name: 1, last_name: 1, specializations: 1 }));
print("Активних абонементів: " + db.members.countDocuments({ "memberships.status": "активний" }));
