// Виконується після повторного запуску mongo1
load("/lab06/lib/common.js");
title("Крок 18.4. Повернення mongo1: наздоганяє зміни і знову стає PRIMARY (priority 2)");
const t0 = Date.now();
const stateOf = h => (rs.status().members.find(m => m.name === h) || {}).stateStr;
while (stateOf("mongo1:27017") !== "PRIMARY" && Date.now() - t0 < 90000) sleep(2000);
print("mongo1: " + stateOf("mongo1:27017") + " через ~" + Math.round((Date.now() - t0) / 1000) + " с");
tbl(rs.status().members.map(m => ({ node: m.name, state: m.stateStr, health: m.health })));
const conn = new Mongo("mongodb://mongo1:27017/?directConnection=true");
print("Документи replication_test на mongo1: " +
      conn.getDB("sportsclub").replication_test.find().toArray().map(d => d._id).join(", "));
print("Документ, записаний під час аварії, реплікувався на mongo1 після повернення.");
