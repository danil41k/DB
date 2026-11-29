// Перевірка резервної копії: порівняння кількості документів у sportsclub і відновленій sportsclub_restore
const src = db.getSiblingDB("sportsclub"), dst = db.getSiblingDB("sportsclub_restore");
const names = src.getCollectionInfos({ type: "collection" }).map(c => c.name).filter(n => !n.startsWith("system.")).sort();
let ok = true;
const rows = names.map(n => {
  const a = src[n].countDocuments(), b = dst[n].countDocuments();
  const ia = src[n].getIndexes().length, ib = dst[n].getIndexes().length;
  if (a !== b || ia !== ib) ok = false;
  return { collection: n, "документів (оригінал)": a, "документів (копія)": b, "індексів": ia + " / " + ib, "збіг": a === b && ia === ib ? "так" : "НІ" };
});
console.table(rows);
const views = dst.getCollectionInfos({ type: "view" }).map(v => v.name).join(", ");
print("Представлення у копії: " + (views || "немає"));
print("Валідатор members у копії: " + (dst.getCollectionInfos({ name: "members" })[0].options.validator ? "є" : "немає"));
print(ok ? "ПЕРЕВІРКА ПРОЙДЕНА: резервна копія повна" : "ПОМИЛКА: дані копії не збігаються");
