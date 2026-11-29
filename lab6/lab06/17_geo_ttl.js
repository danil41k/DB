// Рівень 3, крок 15. Геопросторові індекси (2dsphere), запити за координатами та TTL-індекс
load("/lab06/lib/common.js");

title("Крок 15. Геопросторові запити та TTL-індекс");

// Координати GeoJSON: [довгота, широта]. Площа Театральна у центрі Луцька:
const center = { type: "Point", coordinates: [25.3244, 50.7393] };

step("1. Індекси 2dsphere на філіях і адресах учасників");
print(db.branches.createIndex({ location: "2dsphere" }, { name: "geo_branches" }));
print(db.members.createIndex({ "address.location": "2dsphere" }, { name: "geo_members" }));

step("2. $near: філії від найближчої до найдальшої від Театральної площі (до 3 км)");
tbl(db.branches.find({ location: { $near: { $geometry: center, $maxDistance: 3000 } } }, { name: 1, address: 1 }));

step("3. $geoNear (агрегація): відстань від Театральної площі до кожної філії, м");
tbl(db.branches.aggregate([
  { $geoNear: { near: center, distanceField: "distance_m", spherical: true } },
  { $project: { name: 1, address: 1, distance_m: { $round: ["$distance_m", 0] } } }
]));

step("4. Найближча філія для кожного учасника ($geoNear з координатами його адреси) і чи збігається з домашньою");
// $geoNear не приймає змінну з $lookup, тому для кожного учасника виконується окремий запит
tbl(db.members.find({ "address.location": { $exists: true } }).toArray().map(m => {
  const n = db.branches.aggregate([
    { $geoNear: { near: m.address.location, distanceField: "dist", spherical: true } },
    { $limit: 1 }
  ]).toArray()[0];
  return { member: m.last_name, city: m.address.city, home_branch: m.home_branch,
           nearest: n._id + " " + n.name, distance_m: Math.round(n.dist), same: m.home_branch === n._id ? "так" : "ні" };
}).sort((x, y) => x.distance_m - y.distance_m));

step("5. $geoWithin + $centerSphere: учасники, що живуть у радіусі 1,5 км від філії «Вокзальний»");
const b3 = db.branches.findOne({ _id: "B3" }).location.coordinates;
tbl(db.members.find({ "address.location": { $geoWithin: { $centerSphere: [b3, 1.5 / 6378.1] } } },
                    { first_name: 1, last_name: 1, "address.street": 1 }),
    ["_id", "first_name", "last_name", "address.street"]);

step("6. $geoWithin + $polygon (GeoJSON Polygon): учасники в межах умовного центру міста");
const downtown = { type: "Polygon", coordinates: [[
  [25.3150, 50.7360], [25.3420, 50.7360], [25.3420, 50.7520], [25.3150, 50.7520], [25.3150, 50.7360]
]] };
tbl(db.members.find({ "address.location": { $geoWithin: { $geometry: downtown } } }, { last_name: 1, "address.street": 1 }),
    ["_id", "last_name", "address.street"]);
print("Тарас Шевчук (м. Струмівка) і учасники околиць у полігон не потрапили.");

// ----------------------------------------------------------------------- TTL
step("7. TTL-індекс: тимчасові QR-перепустки на одне відвідування живуть 30 секунд");
db.day_passes.drop();
print(db.day_passes.createIndex({ created_at: 1 }, { name: "ttl_day_passes", expireAfterSeconds: 30 }));
const now = Date.now();
db.day_passes.insertMany([
  { code: "QR-1001", member_id: 9, branch: "B3", created_at: new Date(now - 10 * 60 * 1000) },  // створено 10 хв тому
  { code: "QR-1002", member_id: 4, branch: "B3", created_at: new Date(now - 5 * 60 * 1000) },   // 5 хв тому
  { code: "QR-1003", member_id: 1, branch: "B1", created_at: new Date(now) },                   // щойно
  { code: "QR-1004", member_id: 2, branch: "B1", created_at: "не дата" }                        // TTL ігнорує не-дати
]);
const showPasses = () => tbl(db.day_passes.aggregate([{ $project: { _id: 0, code: 1, member_id: 1, branch: 1,
  created_at: { $cond: [{ $eq: [{ $type: "$created_at" }, "date"] },
                        { $dateToString: { format: "%H:%M:%S", date: "$created_at", timezone: "Europe/Kyiv" } }, "$created_at"] } } }]));
print("Зараз " + new Date().toLocaleTimeString("uk-UA", { timeZone: "Europe/Kyiv" }));
showPasses();

print("Чекаємо, поки фоновий TTL-монітор видалить прострочені перепустки (ttlMonitorSleepSecs = 10)...");
let waited = 0;
while (db.day_passes.countDocuments({ code: { $in: ["QR-1001", "QR-1002"] } }) > 0 && waited < 90) { sleep(2000); waited += 2; }
print("Через ~" + waited + " с залишились:");
showPasses();

print("Чекаємо, поки перепустці QR-1003 мине 30 с...");
while (db.day_passes.countDocuments({ code: "QR-1003" }) > 0 && waited < 120) { sleep(2000); waited += 2; }
print("Через ~" + waited + " с від вставки залишились:");
showPasses();
print("QR-1004 не видаляється: TTL-індекс ігнорує документи, у яких поле created_at — не дата.");
