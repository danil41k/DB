// Виконується на mongo2, коли mongo1 (PRIMARY) зупинено
load("/lab06/lib/common.js");
title("Крок 18.3. Аварія первинного вузла mongo1 → автоматичні вибори");
const t0 = Date.now();
let primary = null;
while (!primary && Date.now() - t0 < 60000) {
  try { primary = rs.status().members.find(m => m.stateStr === "PRIMARY"); } catch (e) { }
  if (!primary) sleep(1000);
}
print("Новий PRIMARY: " + (primary ? primary.name : "не обрано") + " (вибори завершились за ~" + Math.round((Date.now() - t0) / 1000) + " с)");
tbl(rs.status().members.map(m => ({ node: m.name, state: m.stateStr, health: m.health,
                                    heartbeat: (m.lastHeartbeatMessage || "").slice(0, 45) })));
step("Клієнт з рядком підключення набору реплік продовжує працювати: запис під час аварії");
const conn = new Mongo("mongodb://mongo1:27017,mongo2:27017,mongo3:27017/?replicaSet=rs0&serverSelectionTimeoutMS=20000");
const r = conn.getDB("sportsclub").replication_test.insertOne({ _id: "during_failover", note: "записано, коли mongo1 був недоступний", at: new Date() },
                                                               { writeConcern: { w: "majority" } });
print("insertOne: acknowledged = " + r.acknowledged + "; документів у replication_test: " +
      conn.getDB("sportsclub").replication_test.countDocuments());
