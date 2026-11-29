// Крок 3. Створення бази даних sportsclub і колекцій
// Запуск: docker compose exec -T mongo1 mongosh sportsclub --quiet --file /lab06/01_create_collections.js
load("/lab06/lib/common.js");

title("Крок 3. Створення бази даних sportsclub та колекцій");

// Скрипт можна запускати повторно: база створюється з нуля
db.dropDatabase();
print("База даних: " + db.getName());

// Основні колекції (аналоги таблиць members, trainers, training_sessions з лаби 4)
db.createCollection("members");    // учасники клубу з вкладеними абонементами
db.createCollection("trainers");   // тренери з масивами спеціалізацій, сертифікатів, розкладу
db.createCollection("sessions");   // тренування з масивом учасників

// Допоміжна колекція для геопросторових запитів (рівень 3)
db.createCollection("branches");   // філії клубу з координатами

step("Список колекцій");
tbl(db.getCollectionInfos().map(c => ({ name: c.name, type: c.type })));
