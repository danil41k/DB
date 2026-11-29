// Рівень 3, крок 14. Валідація схеми документів з використанням JSON Schema
load("/lab06/lib/common.js");

title("Крок 14. Валідація схеми ($jsonSchema)");

const memberSchema = {
  $jsonSchema: {
    bsonType: "object",
    title: "Учасник спортивного клубу",
    required: ["_id", "first_name", "last_name", "birth_date", "contact", "memberships"],
    properties: {
      _id:        { bsonType: "int", minimum: 1 },
      first_name: { bsonType: "string", minLength: 2, maxLength: 50 },
      last_name:  { bsonType: "string", minLength: 2, maxLength: 50 },
      birth_date: { bsonType: "date", description: "дата народження — тип Date, не рядок" },
      gender:     { enum: ["ч", "ж"] },
      contact: {
        bsonType: "object",
        required: ["phone"],
        properties: {
          phone: { bsonType: "string", pattern: "^0[0-9]{9}$", description: "український номер 0XXXXXXXXX" },
          email: { bsonType: "string", pattern: "^[^@\\s]+@[^@\\s]+\\.[a-z]{2,}$" }
        }
      },
      home_branch:  { enum: ["B1", "B2", "B3", "B4"] },
      goals:        { bsonType: "array", maxItems: 5, uniqueItems: true, items: { bsonType: "string" } },
      visits_count: { bsonType: "int", minimum: 0 },
      memberships: {
        bsonType: "array",
        items: {
          bsonType: "object",
          required: ["plan", "price", "start", "end", "status"],
          properties: {
            plan:   { bsonType: "string" },
            price:  { bsonType: ["int", "double"], minimum: 0, maximum: 50000 },
            start:  { bsonType: "date" },
            end:    { bsonType: "date" },
            status: { enum: ["активний", "завершений", "заморожений"] }
          }
        }
      }
    }
  }
};

step("1. Перевірка: чи всі наявні документи відповідають схемі (до її застосування)");
print("Документів, що НЕ відповідають схемі: " + db.members.countDocuments({ $nor: [memberSchema] }));

step("2. Застосування валідатора до колекції members (collMod)");
print("collMod: ok = " + db.runCommand({ collMod: "members", validator: memberSchema, validationLevel: "strict", validationAction: "error" }).ok);
const opts = db.getCollectionInfos({ name: "members" })[0].options;
print("validationLevel = " + opts.validationLevel + ", validationAction = " + opts.validationAction +
      ", обов'язкові поля: " + opts.validator.$jsonSchema.required.join(", "));

// Допоміжна функція: спроба вставки з коротким поясненням причини відмови
function tryInsert(label, doc) {
  try {
    db.members.insertOne(doc);
    print("[OK]      " + label);
  } catch (e) {
    const details = [];
    (function walk(node, path) {
      if (!node) return;
      (node.propertiesNotSatisfied || []).forEach(p => (p.details || []).forEach(dd => walk(dd, path + p.propertyName + ".")));
      (node.missingProperties || []).forEach(m => details.push("немає поля " + path + m));
      if (node.operatorName && !node.propertiesNotSatisfied && !node.missingProperties && node.reason)
        details.push(path.replace(/\.$/, "") + ": " + node.operatorName + " (" + node.reason + ")");
      (node.details || []).forEach(dd => walk(dd, path));
      (node.schemaRulesNotSatisfied || []).forEach(dd => walk(dd, path));
    })(e.errInfo && e.errInfo.details, "");
    print("[ВІДХИЛЕНО] " + label + " → " + (details.join("; ") || e.message));
  }
}

step("3. Тести валідації");
const ok = {
  _id: 12, first_name: "Віталій", last_name: "Мазурук", birth_date: ISODate("1995-03-03"), gender: "ч",
  contact: { phone: "0991234567", email: "vitalii@ukr.net" }, home_branch: "B2", goals: ["сила"],
  memberships: [{ plan: "Місячний", price: 800, start: ISODate("2026-12-01"), end: ISODate("2027-01-01"), status: "активний" }],
  visits_count: 0
};
tryInsert("коректний документ", ok);
tryInsert("немає прізвища і абонементів", { _id: 13, first_name: "Без", birth_date: ISODate("2000-01-01"), contact: { phone: "0991111111" } });
tryInsert("телефон у форматі +380 і хибний email",
          Object.assign({}, ok, { _id: 14, contact: { phone: "+380991234567", email: "not-an-email" } }));
tryInsert("дата народження рядком",
          Object.assign({}, ok, { _id: 15, contact: { phone: "0992223344" }, birth_date: "1995-03-03" }));
tryInsert("неіснуючий статус і від'ємна ціна абонемента",
          Object.assign({}, ok, { _id: 16, contact: { phone: "0993334455" },
            memberships: [{ plan: "Місячний", price: -100, start: ISODate("2026-12-01"), end: ISODate("2027-01-01"), status: "оплачений" }] }));
tryInsert("неіснуюча філія B9", Object.assign({}, ok, { _id: 17, contact: { phone: "0994445566" }, home_branch: "B9" }));

step("4. Валідація діє і на оновлення");
try {
  db.members.updateOne({ _id: 1 }, { $set: { "contact.phone": "12345" } });
} catch (e) { print("[ВІДХИЛЕНО] updateOne contact.phone = '12345' → " + e.message.split(":")[0]); }
try {
  db.members.updateOne({ _id: 1 }, { $set: { visits_count: -5 } });
} catch (e) { print("[ВІДХИЛЕНО] updateOne visits_count = -5 → " + e.message.split(":")[0]); }
res(db.members.updateOne({ _id: 1 }, { $inc: { visits_count: NumberInt(1) } }));

step("5. Режим validationAction: \"warn\" — документ записується, а порушення лише логуються");
db.runCommand({ collMod: "members", validationAction: "warn" });
tryInsert("неіснуюча філія у режимі warn", Object.assign({}, ok, { _id: 18, contact: { phone: "0995556677" }, home_branch: "B9" }));
db.members.deleteOne({ _id: 18 });
db.runCommand({ collMod: "members", validationAction: "error" });
print("Повернуто validationAction = error. Документів у members: " + db.members.countDocuments());
