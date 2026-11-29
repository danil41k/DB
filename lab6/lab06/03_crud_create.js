// Крок 5.1. CRUD — Create: вставка одного та багатьох документів
load("/lab06/lib/common.js");

title("Крок 5.1. Вставка документів (insertOne, insertMany)");

step("insertOne — новий учасник з вкладеним абонементом");
let r = db.members.insertOne({
  _id: 11, first_name: "Софія", last_name: "Ткачук", birth_date: ISODate("2004-02-09"), gender: "ж",
  contact: { phone: "0631112233", email: "sofia.t@gmail.com" },
  address: { city: "Луцьк", street: "вул. Чорновола, 8", location: { type: "Point", coordinates: [25.3340, 50.7460] } },
  registration_date: new Date(), home_branch: "B1", goals: ["танці", "гнучкість"],
  memberships: [{ plan: "Місячний", price: 800, start: ISODate("2026-11-29"), end: ISODate("2026-12-29"), status: "активний" }],
  visits_count: 0
});
res(r);

step("insertMany — два нових тренування одним запитом");
r = db.sessions.insertMany([
  { _id: 11, title: "Вечірній бокс для початківців", type: "групове", level: "початковий",
    trainer_id: 2, branch: "B1", hall: { name: "Ринг", floor: 1 },
    date: ISODate("2026-12-05"), start: "19:30", end: "20:30", max_participants: 12, price: 100,
    participants: [11], tags: ["бокс"], description: "Базова стійка, прямі удари і робота ніг для новачків." },
  { _id: 12, title: "Йога вихідного дня", type: "групове", level: "початковий",
    trainer_id: 8, branch: "B2", hall: { name: "Зал йоги", floor: 1 },
    date: ISODate("2026-12-06"), start: "09:00", end: "10:00", max_participants: 12, price: 0,
    participants: [], tags: ["йога"], description: "Плавна йога і розтяжка для гарного початку суботи." }
]);
res(r);

step("insertMany з ordered:false — дублікат _id не зупиняє вставку інших документів");
try {
  db.trainers.insertMany([
    { _id: 3, first_name: "Дублікат", last_name: "Тренера" },           // _id: 3 вже існує
    { _id: 11, first_name: "Наталія", last_name: "Онищук", specializations: ["Аквааеробіка", "Плавання"],
      phone: "0682223344", salary: 23500, experience_years: 5, branch: "B3", rating: 4.5,
      certificates: [{ name: "Aqua Fitness", year: 2021 }], schedule: [{ day: "Ср", from: "09:00", to: "13:00" }],
      bio: "Аквааеробіка і навчання плаванню дорослих у басейні." }
  ], { ordered: false });
} catch (e) {
  print("Помилка: " + e.writeErrors.map(w => w.errmsg).join("; "));
  print("Вставлено документів: " + e.result.insertedCount);
}

step("Результат");
tbl(["members", "trainers", "sessions"].map(c => ({ collection: c, documents: db[c].countDocuments() })));
