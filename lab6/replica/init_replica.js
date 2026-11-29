// Ініціалізація набору реплік rs0 з трьох вузлів.
// Виконується контейнером mongo-init після старту mongo1..mongo3.
// Повторний запуск безпечний: якщо набір уже створено, нічого не змінюється.

function waitFor(check, what, seconds) {
  for (let i = 0; i < seconds; i++) {
    try { if (check()) return true; } catch (e) { /* вузол ще не готовий */ }
    sleep(1000);
  }
  throw new Error("Не дочекались: " + what);
}

// 1. Чекаємо, поки всі три mongod почнуть приймати з'єднання
["mongo1", "mongo2", "mongo3"].forEach(h => {
  waitFor(() => new Mongo(h + ":27017").getDB("admin").runCommand({ ping: 1 }).ok === 1,
          "вузол " + h, 60);
  print("Вузол " + h + " доступний");
});

// 2. Створюємо набір реплік, якщо його ще немає
let initialized = true;
try {
  rs.status();
} catch (e) {
  if (e.codeName !== "NotYetInitialized") throw e;
  initialized = false;
}

if (!initialized) {
  const res = rs.initiate({
    _id: "rs0",
    members: [
      { _id: 0, host: "mongo1:27017", priority: 2 },  // бажаний первинний вузол
      { _id: 1, host: "mongo2:27017", priority: 1 },
      { _id: 2, host: "mongo3:27017", priority: 1 }
    ]
  });
  print("rs.initiate(): ok = " + res.ok);
} else {
  print("Набір реплік rs0 уже ініціалізовано");
}

// 3. Чекаємо вибору первинного вузла
// (mongo1 має найвищий пріоритет, тому після перезапуску він повертає собі роль PRIMARY)
waitFor(() => rs.status().members.some(m => m.name === "mongo1:27017" && m.stateStr === "PRIMARY"), "PRIMARY на mongo1", 90);
rs.status().members.forEach(m => print(m.name + "  " + m.stateStr));
