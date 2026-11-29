// Крок 4. Заповнення колекцій: по 10 документів у members, trainers, sessions (+ 3 філії)
// Документи мають різну структуру: вкладені документи, масиви, масиви вкладених документів,
// необов'язкові поля, яких немає в інших документах колекції.
load("/lab06/lib/common.js");

title("Крок 4. Заповнення колекцій даними");

// ---------------------------------------------------------------- філії
db.branches.insertMany([
  { _id: "B1", name: "Центральний", address: "вул. Лесі Українки, 30",
    location: { type: "Point", coordinates: [25.3254, 50.7472] },
    halls: ["Тренажерний", "Зал групових програм", "Ринг"], open: "07:00", close: "22:00" },
  { _id: "B2", name: "Східний", address: "просп. Соборності, 11",
    location: { type: "Point", coordinates: [25.3552, 50.7536] },
    halls: ["Тренажерний", "Зал йоги"], open: "08:00", close: "21:00" },
  { _id: "B3", name: "Вокзальний", address: "вул. Конякіна, 5",
    location: { type: "Point", coordinates: [25.3010, 50.7612] },
    halls: ["Тренажерний", "Кросфіт-зона", "Басейн"], open: "06:30", close: "23:00", pool: { length_m: 25, lanes: 4 } }
]);

// ---------------------------------------------------------------- учасники
// memberships — масив вкладених документів (у реляційній БД це окрема таблиця member_memberships)
db.members.insertMany([
  { _id: 1, first_name: "Іван", last_name: "Петренко", birth_date: ISODate("2000-01-11"), gender: "ч",
    contact: { phone: "0501111111", email: "ivan@gmail.com" },
    address: { city: "Луцьк", street: "вул. Винниченка, 14", location: { type: "Point", coordinates: [25.3301, 50.7449] } },
    registration_date: ISODate("2025-12-20"), home_branch: "B1", goals: ["схуднення", "витривалість"],
    memberships: [
      { plan: "Місячний", price: 800, start: ISODate("2026-01-01"), end: ISODate("2026-02-01"), status: "завершений" },
      { plan: "Річний", price: 7200, start: ISODate("2026-02-01"), end: ISODate("2027-02-01"), status: "активний" }
    ], visits_count: 64 },
  { _id: 2, first_name: "Олег", last_name: "Савчук", birth_date: ISODate("1999-05-20"), gender: "ч",
    contact: { phone: "0502222222", email: "oleg@gmail.com" },
    address: { city: "Луцьк", street: "просп. Волі, 40", location: { type: "Point", coordinates: [25.3388, 50.7505] } },
    registration_date: ISODate("2025-12-28"), home_branch: "B1", goals: ["сила", "маса"],
    memberships: [
      { plan: "Квартальний", price: 2100, start: ISODate("2026-09-01"), end: ISODate("2026-12-01"), status: "активний" }
    ], visits_count: 31 },
  { _id: 3, first_name: "Марія", last_name: "Коваль", birth_date: ISODate("2001-03-14"), gender: "ж",
    contact: { phone: "0503333333", email: "maria@gmail.com", telegram: "@maria_k" },
    address: { city: "Луцьк", street: "вул. Соборності, 3", location: { type: "Point", coordinates: [25.3570, 50.7550] } },
    registration_date: ISODate("2026-01-05"), home_branch: "B2", goals: ["гнучкість", "здоров'я спини"],
    memberships: [
      { plan: "Піврічний", price: 3900, start: ISODate("2026-07-01"), end: ISODate("2027-01-01"), status: "активний" }
    ], visits_count: 48 },
  { _id: 4, first_name: "Юлія", last_name: "Гнатюк", birth_date: ISODate("2002-07-18"), gender: "ж",
    contact: { phone: "0504444444", email: "yulia@gmail.com" },
    address: { city: "Луцьк", street: "вул. Ковельська, 50", location: { type: "Point", coordinates: [25.3090, 50.7570] } },
    registration_date: ISODate("2026-01-10"), home_branch: "B3", goals: ["схуднення"],
    memberships: [
      { plan: "Студентський", price: 600, start: ISODate("2026-10-01"), end: ISODate("2026-11-01"), status: "завершений" },
      { plan: "Студентський", price: 600, start: ISODate("2026-11-01"), end: ISODate("2026-12-01"), status: "активний" }
    ], visits_count: 19, student_card: "ВК-221045" },
  { _id: 5, first_name: "Андрій", last_name: "Мельник", birth_date: ISODate("1998-09-25"), gender: "ч",
    contact: { phone: "0505555555", email: "andrii@gmail.com" },
    address: { city: "Луцьк", street: "вул. Рівненська, 76", location: { type: "Point", coordinates: [25.3720, 50.7480] } },
    registration_date: ISODate("2026-02-02"), home_branch: "B2", goals: ["бокс", "витривалість"],
    memberships: [
      { plan: "VIP Місяць", price: 1500, start: ISODate("2026-11-10"), end: ISODate("2026-12-10"), status: "активний",
        extras: ["особиста шафка", "рушник"] }
    ], visits_count: 27 },
  { _id: 6, first_name: "Максим", last_name: "Левицький", birth_date: ISODate("2003-04-21"), gender: "ч",
    contact: { phone: "0506666666", email: "maksym@gmail.com" },
    address: { city: "Луцьк", street: "вул. Залізнична, 9", location: { type: "Point", coordinates: [25.3035, 50.7625] } },
    registration_date: ISODate("2026-03-15"), home_branch: "B3", goals: ["кросфіт", "сила"],
    memberships: [
      { plan: "VIP Квартал", price: 4200, start: ISODate("2026-04-01"), end: ISODate("2026-07-01"), status: "завершений" }
    ], visits_count: 22 },
  { _id: 7, first_name: "Оксана", last_name: "Романюк", birth_date: ISODate("2000-08-08"), gender: "ж",
    contact: { phone: "0507777777", email: "oksana@gmail.com" },
    address: { city: "Луцьк", street: "вул. Шопена, 21", location: { type: "Point", coordinates: [25.3200, 50.7420] } },
    registration_date: ISODate("2026-04-01"), home_branch: "B1", goals: ["пілатес", "гнучкість"],
    memberships: [
      { plan: "VIP Півроку", price: 8100, start: ISODate("2026-06-01"), end: ISODate("2026-12-01"), status: "активний" }
    ], visits_count: 55,
    emergency_contact: { name: "Романюк Петро", relation: "батько", phone: "0661234567" } },
  { _id: 8, first_name: "Тарас", last_name: "Шевчук", birth_date: ISODate("1997-11-12"), gender: "ч",
    contact: { phone: "0508888888", email: "taras@gmail.com" },
    address: { city: "Струмівка", street: "вул. Центральна, 2", location: { type: "Point", coordinates: [25.4180, 50.7100] } },
    registration_date: ISODate("2026-05-20"), home_branch: "B2", goals: ["пауерліфтинг"],
    memberships: [
      { plan: "VIP Рік", price: 15000, start: ISODate("2026-06-01"), end: ISODate("2027-06-01"), status: "активний" }
    ], visits_count: 70, medical_notes: ["травма коліна 2024"] },
  { _id: 9, first_name: "Назар", last_name: "Климчук", birth_date: ISODate("2002-06-30"), gender: "ч",
    contact: { phone: "0509999999" },   // немає email — документи не зобов'язані мати однакові поля
    address: { city: "Луцьк", street: "вул. Гордіюк, 33", location: { type: "Point", coordinates: [25.2950, 50.7380] } },
    registration_date: ISODate("2026-08-11"), home_branch: "B3", goals: ["плавання"],
    memberships: [], visits_count: 0 },
  { _id: 10, first_name: "Ірина", last_name: "Сидорук", birth_date: ISODate("2001-12-15"), gender: "ж",
    contact: { phone: "0501234567", email: "iryna@gmail.com" },
    address: { city: "Луцьк", street: "вул. Кривий Вал, 18", location: { type: "Point", coordinates: [25.3270, 50.7395] } },
    registration_date: ISODate("2026-09-03"), home_branch: "B1", goals: ["йога", "стретчинг"],
    memberships: [
      { plan: "Ранковий", price: 500, start: ISODate("2026-11-15"), end: ISODate("2026-12-15"), status: "активний" }
    ], visits_count: 9 }
]);

// ---------------------------------------------------------------- тренери
db.trainers.insertMany([
  { _id: 1, first_name: "Сергій", last_name: "Бойко", specializations: ["Фітнес", "Функціональний тренінг"],
    phone: "0671111111", salary: 25000, experience_years: 8, branch: "B1", rating: 4.7,
    certificates: [{ name: "Fitness Instructor", year: 2018 }, { name: "Kettlebell Level 1", year: 2021 }],
    schedule: [{ day: "Пн", from: "08:00", to: "14:00" }, { day: "Ср", from: "08:00", to: "14:00" }, { day: "Пт", from: "12:00", to: "20:00" }],
    bio: "Проводить функціональні тренування для початківців, допомагає схуднути та покращити витривалість." },
  { _id: 2, first_name: "Руслан", last_name: "Демчук", specializations: ["Бокс", "Кікбоксинг"],
    phone: "0672222222", salary: 28000, experience_years: 12, branch: "B1", rating: 4.9,
    certificates: [{ name: "Тренер з боксу І категорії", year: 2015 }],
    schedule: [{ day: "Вт", from: "16:00", to: "21:00" }, { day: "Чт", from: "16:00", to: "21:00" }],
    bio: "Майстер спорту з боксу. Тренує ударну техніку, роботу на лапах і спаринги." },
  { _id: 3, first_name: "Олена", last_name: "Лісова", specializations: ["Йога", "Медитація"],
    phone: "0673333333", salary: 23000, experience_years: 6, branch: "B2", rating: 4.8,
    certificates: [{ name: "Yoga Alliance RYT-200", year: 2020 }],
    schedule: [{ day: "Пн", from: "18:00", to: "21:00" }, { day: "Сб", from: "09:00", to: "13:00" }],
    bio: "Хатха-йога та дихальні практики. Заняття для здоров'я спини і зняття стресу." },
  { _id: 4, first_name: "Марина", last_name: "Козак", specializations: ["Пілатес", "Стретчинг"],
    phone: "0674444444", salary: 22000, experience_years: 4, branch: "B2", rating: 4.5,
    certificates: [{ name: "Mat Pilates", year: 2022 }, { name: "Stretching Coach", year: 2023 }],
    schedule: [{ day: "Вт", from: "09:00", to: "13:00" }, { day: "Чт", from: "09:00", to: "13:00" }],
    bio: "Пілатес на килимках, розтяжка і зміцнення м'язів кору." },
  { _id: 5, first_name: "Антон", last_name: "Ковчук", specializations: ["Кросфіт", "Важка атлетика"],
    phone: "0675555555", salary: 30000, experience_years: 9, branch: "B3", rating: 4.6,
    certificates: [{ name: "CrossFit Level 2", year: 2019 }],
    schedule: [{ day: "Пн", from: "17:00", to: "21:00" }, { day: "Ср", from: "17:00", to: "21:00" }, { day: "Сб", from: "10:00", to: "14:00" }],
    bio: "Інтенсивні кросфіт-тренування, робота зі штангою та гирями." },
  { _id: 6, first_name: "Віктор", last_name: "Гуменюк", specializations: ["Кардіо"],
    phone: "0676666666", salary: 24000, experience_years: 5, branch: "B3", rating: 4.3,
    certificates: [],
    schedule: [{ day: "Вт", from: "07:00", to: "12:00" }],
    bio: "Кардіотренування, інтервальний біг і велотренажери для схуднення." },
  { _id: 7, first_name: "Дмитро", last_name: "Паламарчук", specializations: ["TRX", "Функціональний тренінг"],
    phone: "0677777777", salary: 26000, experience_years: 7, branch: "B1", rating: 4.4,
    certificates: [{ name: "TRX Suspension Training", year: 2020 }],
    schedule: [{ day: "Ср", from: "18:00", to: "21:00" }, { day: "Пт", from: "18:00", to: "21:00" }],
    bio: "Тренування з петлями TRX на всі групи м'язів, баланс і координація." },
  { _id: 8, first_name: "Катерина", last_name: "Мороз", specializations: ["Стретчинг", "Йога"],
    phone: "0678888888", salary: 21000, experience_years: 3, branch: "B2", rating: 4.6,
    certificates: [{ name: "Stretching Coach", year: 2023 }],
    schedule: [{ day: "Пн", from: "10:00", to: "14:00" }, { day: "Пт", from: "10:00", to: "14:00" }],
    bio: "Розтяжка та шпагат для дорослих, м'яке відновлення після силових тренувань." },
  { _id: 9, first_name: "Ігор", last_name: "Шпак", specializations: ["Пауерліфтинг", "Важка атлетика"],
    phone: "0679999999", salary: 32000, experience_years: 15, branch: "B2", rating: 5.0,
    certificates: [{ name: "Майстер спорту з пауерліфтингу", year: 2010 }, { name: "Суддя національної категорії", year: 2017 }],
    schedule: [{ day: "Вт", from: "17:00", to: "22:00" }, { day: "Чт", from: "17:00", to: "22:00" }, { day: "Сб", from: "12:00", to: "16:00" }],
    bio: "Силові тренування: присідання, жим лежачи, станова тяга. Підготовка до змагань." },
  { _id: 10, first_name: "Богдан", last_name: "Ткачук", specializations: ["Бодібілдинг"],
    phone: "0671231234", salary: 29000, experience_years: 10, branch: "B3", rating: 4.7,
    certificates: [{ name: "Personal Trainer", year: 2016 }],
    schedule: [{ day: "Пн", from: "12:00", to: "18:00" }, { day: "Чт", from: "12:00", to: "18:00" }],
    bio: "Набір м'язової маси, програми харчування і персональні тренування в тренажерному залі.",
    social: { instagram: "@bohdan_fit" } }
]);

// ---------------------------------------------------------------- тренування
// participants — масив id учасників (у реляційній БД це таблиця attendance)
db.sessions.insertMany([
  { _id: 1, title: "Ранкове функціональне тренування", type: "групове", level: "початковий",
    trainer_id: 1, branch: "B1", hall: { name: "Зал групових програм", floor: 2 },
    date: ISODate("2026-11-02"), start: "08:00", end: "09:00", max_participants: 15, price: 0,
    participants: [1, 2, 10], tags: ["функціональний", "ранок"],
    description: "Функціональне тренування для початківців: присідання, випади, планка. Покращує витривалість." },
  { _id: 2, title: "Бокс: техніка ударів", type: "групове", level: "середній",
    trainer_id: 2, branch: "B1", hall: { name: "Ринг", floor: 1 },
    date: ISODate("2026-11-03"), start: "18:00", end: "19:30", max_participants: 10, price: 150,
    participants: [2, 5, 8, 6], tags: ["бокс", "єдиноборства"],
    description: "Ударна техніка боксу, робота на лапах, захист і пересування по рингу." },
  { _id: 3, title: "Хатха-йога", type: "групове", level: "початковий",
    trainer_id: 3, branch: "B2", hall: { name: "Зал йоги", floor: 1 },
    date: ISODate("2026-11-09"), start: "19:00", end: "20:00", max_participants: 12, price: 0,
    participants: [3, 7, 10, 4], tags: ["йога", "розслаблення"],
    description: "Йога для здоров'я спини: асани, дихальні вправи та медитація наприкінці заняття." },
  { _id: 4, title: "Пілатес для кору", type: "групове", level: "середній",
    trainer_id: 4, branch: "B2", hall: { name: "Зал йоги", floor: 1 },
    date: ISODate("2026-11-10"), start: "10:00", end: "11:00", max_participants: 12, price: 100,
    participants: [3, 7], tags: ["пілатес", "кор"],
    description: "Пілатес на килимках: зміцнення м'язів кору, постава і гнучкість." },
  { _id: 5, title: "Кросфіт WOD", type: "групове", level: "просунутий",
    trainer_id: 5, branch: "B3", hall: { name: "Кросфіт-зона", floor: 1 },
    date: ISODate("2026-11-11"), start: "18:00", end: "19:00", max_participants: 8, price: 200,
    participants: [6, 2, 8, 5, 1, 4, 9, 10], tags: ["кросфіт", "інтенсив"],
    description: "Інтенсивне кросфіт-тренування дня: штанга, гирі, бурпі та стрибки на скриню." },
  { _id: 6, title: "Інтервальне кардіо", type: "групове", level: "початковий",
    trainer_id: 6, branch: "B3", hall: { name: "Тренажерний", floor: 2 },
    date: ISODate("2026-11-17"), start: "07:30", end: "08:15", max_participants: 20, price: 0,
    participants: [4, 1], tags: ["кардіо", "схуднення"],
    description: "Інтервальні кардіотренування на біговій доріжці та велотренажері для схуднення." },
  { _id: 7, title: "TRX на все тіло", type: "групове", level: "середній",
    trainer_id: 7, branch: "B1", hall: { name: "Зал групових програм", floor: 2 },
    date: ISODate("2026-11-18"), start: "19:00", end: "20:00", max_participants: 10, price: 120,
    participants: [1, 7, 2], tags: ["trx", "функціональний"],
    description: "Тренування з петлями TRX: баланс, координація і сила всіх груп м'язів." },
  { _id: 8, title: "Стретчинг і шпагат", type: "групове", level: "початковий",
    trainer_id: 8, branch: "B2", hall: { name: "Зал йоги", floor: 1 },
    date: ISODate("2026-11-20"), start: "11:00", end: "12:00", max_participants: 12, price: 0,
    participants: [10, 3, 4, 7], tags: ["розтяжка", "гнучкість"],
    description: "Розтяжка для дорослих, підготовка до шпагату і відновлення після силових тренувань." },
  { _id: 9, title: "Персональне тренування: присідання і жим", type: "персональне", level: "просунутий",
    trainer_id: 9, branch: "B2", hall: { name: "Тренажерний", floor: 1 },
    date: ISODate("2026-11-24"), start: "17:00", end: "18:30", max_participants: 1, price: 500,
    participants: [8], tags: ["пауерліфтинг", "персональне"],
    description: "Персональне силове тренування: техніка присідань зі штангою і жиму лежачи." },
  { _id: 10, title: "Набір маси: верх тіла", type: "персональне", level: "середній",
    trainer_id: 10, branch: "B3", hall: { name: "Тренажерний", floor: 2 },
    date: ISODate("2026-12-03"), start: "13:00", end: "14:00", max_participants: 1, price: 450,
    participants: [], tags: ["бодібілдинг", "персональне"],
    description: "Персональна програма набору м'язової маси для грудей, спини і рук у тренажерному залі." }
]);

step("Кількість документів у колекціях");
tbl(["members", "trainers", "sessions", "branches"].map(c => ({ collection: c, documents: db[c].countDocuments() })));

step("Приклад документа учасника (вкладені документи та масиви)");
printjson(db.members.findOne({ _id: 7 }));
