// Крок 5.4. CRUD — Delete: видалення документів за умовами
load("/lab06/lib/common.js");

title("Крок 5.4. Видалення документів");

// Тимчасові документи, щоб не зіпсувати основні дані для наступних кроків
db.sessions.insertMany([
  { _id: 901, title: "Скасоване тренування А", trainer_id: 6, date: ISODate("2026-10-01"), status: "скасовано", participants: [] },
  { _id: 902, title: "Скасоване тренування Б", trainer_id: 6, date: ISODate("2026-10-08"), status: "скасовано", participants: [] },
  { _id: 903, title: "Тестове тренування", trainer_id: 1, date: ISODate("2026-10-15"), status: "тест", participants: [] }
]);
db.members.insertOne({ _id: 999, first_name: "Тест", last_name: "Видалення", contact: { phone: "0000000000" }, goals: [], memberships: [] });

step("Тренування до видалення");
tbl(db.sessions.find({ _id: { $gte: 900 } }, { title: 1, status: 1 }));

step("1. deleteOne за _id");
res(db.sessions.deleteOne({ _id: 903 }));

step("2. deleteMany за умовою: усі скасовані тренування");
res(db.sessions.deleteMany({ status: "скасовано" }));

step("3. findOneAndDelete — видаляє і повертає видалений документ");
printjson(db.members.findOneAndDelete({ last_name: "Видалення" }, { projection: { first_name: 1, last_name: 1 } }));

step("4. deleteMany без збігів нічого не видаляє");
res(db.sessions.deleteMany({ date: { $lt: ISODate("2020-01-01") } }));

step("Після видалення");
print("Тимчасових тренувань залишилось: " + db.sessions.countDocuments({ _id: { $gte: 900 } }));
tbl(["members", "trainers", "sessions"].map(c => ({ collection: c, documents: db[c].countDocuments() })));
