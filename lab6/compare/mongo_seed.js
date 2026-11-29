// Порівняльний аналіз (крок 20). Документна модель тих самих даних, що й у pg_seed.sql (база sportsclub_cmp).
//   members  — учасник + вкладений масив абонементів (назва і ціна тарифу скопійовані — денормалізація)
//   trainers — тренери
//   sessions — тренування + масив id учасників (замість таблиці attendance) + ім'я тренера (денормалізація)
const cmp = db.getSiblingDB("sportsclub_cmp");
cmp.dropDatabase();

const names = ["Іван", "Олег", "Марія", "Юлія", "Андрій", "Максим", "Оксана", "Тарас", "Назар", "Ірина",
               "Софія", "Богдан", "Анна", "Дмитро", "Олена", "Віктор", "Катерина", "Роман", "Наталія", "Павло"];
const surnames = ["Петренко", "Савчук", "Коваль", "Гнатюк", "Мельник", "Левицький", "Романюк", "Шевчук", "Климчук", "Сидорук",
                  "Ткачук", "Бойко", "Кравчук", "Мороз", "Лисенко", "Онищук", "Поліщук", "Юхимчук", "Зінчук", "Марчук"];
const plans = [["Місячний", 1, 800], ["Квартальний", 3, 2100], ["Піврічний", 6, 3900], ["Річний", 12, 7200], ["VIP Місяць", 1, 1500],
               ["VIP Квартал", 3, 4200], ["VIP Півроку", 6, 8100], ["VIP Рік", 12, 15000], ["Студентський", 1, 600], ["Ранковий", 1, 500]];
const trainers = [["Сергій", "Бойко", "Фітнес", 25000], ["Руслан", "Демчук", "Бокс", 28000], ["Олена", "Лісова", "Йога", 23000],
                  ["Марина", "Козак", "Пілатес", 22000], ["Антон", "Ковчук", "Кросфіт", 30000], ["Віктор", "Гуменюк", "Кардіо", 24000],
                  ["Дмитро", "Паламарчук", "TRX", 26000], ["Катерина", "Мороз", "Стретчинг", 21000], ["Ігор", "Шпак", "Пауерліфтинг", 32000],
                  ["Богдан", "Ткачук", "Бодібілдинг", 29000]];
const DAY = 86400000;
const day = (y, m, d, plus) => new Date(Date.UTC(y, m - 1, d) + plus * DAY);
const addMonths = (dt, k) => { const x = new Date(dt); x.setUTCMonth(x.getUTCMonth() + k); return x; };
const N = 20000, S = 3000;

cmp.trainers.insertMany(trainers.map((t, i) => ({ _id: i + 1, first_name: t[0], last_name: t[1], specialization: t[2], salary: t[3] })));

let batch = [];
for (let i = 1; i <= N; i++) {
  const reg = day(2024, 1, 1, (i * 13) % 1060);
  const ms = [];
  for (let j = 0; j <= i % 3; j++) {
    const p = plans[(i * 3 + j * 7) % 10];
    const start = new Date(reg.getTime() + j * 120 * DAY);
    ms.push({ plan: p[0], months: p[1], price: p[2], start: start, end: addMonths(start, p[1]) });
  }
  batch.push({ _id: i, first_name: names[i % 20], last_name: surnames[(i * 7) % 20], birth_date: day(1975, 1, 1, (i * 97) % 12000),
               phone: "05" + String(i).padStart(8, "0"), email: "m" + i + "@club.ua", registration_date: reg, memberships: ms });
  if (batch.length === 5000) { cmp.members.insertMany(batch); batch = []; }
}

for (let s = 1; s <= S; s++) {
  const participants = [];
  for (let q = 0; q <= 9 + s % 31; q++) participants.push(1 + (s * 131 + q * 7919) % N);
  const t = trainers[s % 10];
  batch.push({ _id: s, trainer_id: 1 + s % 10, trainer_name: t[0] + " " + t[1], name: "Тренування №" + s,
               date: day(2025, 1, 1, s % 700), start: (8 + s % 12) + ":00", max_participants: 40, participants: participants });
}
cmp.sessions.insertMany(batch);

cmp.sessions.createIndex({ date: 1 });
cmp.sessions.createIndex({ participants: 1 });

console.table([
  { collection: "members", documents: cmp.members.countDocuments(),
    "вкладених абонементів": cmp.members.aggregate([{ $group: { _id: null, n: { $sum: { $size: "$memberships" } } } }]).next().n },
  { collection: "sessions", documents: cmp.sessions.countDocuments(),
    "вкладених відвідувань": cmp.sessions.aggregate([{ $group: { _id: null, n: { $sum: { $size: "$participants" } } } }]).next().n },
  { collection: "trainers", documents: cmp.trainers.countDocuments(), "вкладених абонементів": "" }
]);
