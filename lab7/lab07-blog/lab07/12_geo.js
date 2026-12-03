// Рівень 3. Геолокація постів і пошук за координатами
load("/lab07/lib/common.js");

title("Рівень 3. Геолокація постів");

const here = { type: "Point", coordinates: [25.3244, 50.7393] };       // Театральний майдан, Луцьк

step("1. Пости з геолокацією в межах 1 км, від найближчого ($near, індекс 2dsphere)");
tbl(db.posts.find({ status: "published", location: { $near: { $geometry: here, $maxDistance: 1000 } } },
                  { title: 1, "location.place": 1 }).limit(8), ["title", "location.place"]);

step("2. Відстань до кожного місця ($geoNear) і кількість постів про нього");
tbl(db.posts.aggregate([
  { $geoNear: { near: here, distanceField: "dist", spherical: true, query: { status: "published" } } },
  { $group: { _id: "$location.place", posts: { $sum: 1 }, distance_m: { $min: "$dist" } } },
  { $sort: { distance_m: 1 } },
  { $project: { _id: 0, place: "$_id", posts: 1, distance_m: { $round: ["$distance_m", 0] } } }
]), ["place", "distance_m", "posts"]);

step("3. Пости в радіусі 700 м від Східної філії ($geoWithin + $centerSphere)");
tbl(db.posts.find({ location: { $geoWithin: { $centerSphere: [[25.3552, 50.7536], 0.7 / 6378.1] } } },
                  { title: 1, "location.place": 1 }), ["title", "location.place"]);

step("4. Пости в межах полігона «історичний центр» ($geoWithin + Polygon)");
tbl(db.posts.find({ location: { $geoWithin: { $geometry: { type: "Polygon", coordinates: [[
  [25.3100, 50.7330], [25.3330, 50.7330], [25.3330, 50.7420], [25.3100, 50.7420], [25.3100, 50.7330]]] } } } },
                  { title: 1, "location.place": 1 }), ["title", "location.place"]);

step("5. Найближчі 3 пости до точки, яку вводить користувач на сторінці «Мапа» (Вокзальна філія)");
tbl(db.posts.aggregate([
  { $geoNear: { near: { type: "Point", coordinates: [25.3010, 50.7612] }, distanceField: "dist", spherical: true } },
  { $limit: 3 },
  { $project: { _id: 0, title: 1, place: "$location.place", distance_m: { $round: ["$dist", 0] } } }
]), ["title", "place", "distance_m"]);

step("План: GEO_NEAR_2DSPHERE з індексу geo_location");
print(planStats(db.posts.find({ location: { $near: { $geometry: here } } }).limit(1).explain("executionStats")).plan);
