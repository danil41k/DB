// Запис на первинний вузол і читання цього документа з кожного вузла окремо
load("/lab06/lib/common.js");
title("Крок 18.2. Реплікація запису на всі вузли");
const c = db.getSiblingDB("sportsclub").replication_test;
c.drop();
const r = c.insertOne({ _id: "before_failover", note: "записано на PRIMARY", at: new Date() },
                      { writeConcern: { w: "majority", wtimeout: 5000 } });
print("insertOne з writeConcern {w: 'majority'}: acknowledged = " + r.acknowledged);
sleep(1000);
tbl(["mongo1", "mongo2", "mongo3"].map(h => {
  const conn = new Mongo("mongodb://" + h + ":27017/?directConnection=true&readPreference=secondaryPreferred");
  const hello = conn.getDB("admin").runCommand({ hello: 1 });
  const doc = conn.getDB("sportsclub").replication_test.findOne({ _id: "before_failover" });
  return { node: h, role: hello.isWritablePrimary ? "PRIMARY" : "SECONDARY",
           "документ знайдено": doc ? "так" : "ні", members_count: conn.getDB("sportsclub").members.countDocuments() };
}));
step("Запис безпосередньо на вторинний вузол заборонено");
try {
  new Mongo("mongodb://mongo2:27017/?directConnection=true").getDB("sportsclub").replication_test.insertOne({ x: 1 });
} catch (e) { print("mongo2: " + e.message); }
