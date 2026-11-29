// Система версіонування документів.
// Ідея: у самому документі зберігається лише поточний стан і номер версії (_version),
// а в колекції <назва>_changes — журнал змін: для кожної версії ЛИШЕ змінені поля (старе → нове значення).
// Так історія займає мало місця, а будь-яку попередню версію можна відновити, «відмотавши» зміни назад.
// Зміна документа і запис у журнал виконуються в одній транзакції (потрібен набір реплік).

var Versioning = {
  // Поля, які не версіонуються
  SKIP: ["_id", "_version", "_updated_at", "_updated_by"],

  changesOf(coll) { return coll.getDB().getCollection(coll.getName() + "_changes"); },

  // Порівняння двох станів документа: список {field, old, new}; видалене поле має new = undefined
  diff(before, after) {
    const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
    const out = [];
    keys.forEach(k => {
      if (Versioning.SKIP.includes(k)) return;
      const a = before ? before[k] : undefined, b = after ? after[k] : undefined;
      if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ field: k, old: a === undefined ? null : a, new: b === undefined ? null : b,
                                                              removed: b === undefined, added: a === undefined });
    });
    return out;
  },

  // Перший запис документа: версія 1
  insert(coll, doc, user) {
    const session = coll.getDB().getMongo().startSession();
    try {
      session.withTransaction(() => {
        const c = session.getDatabase(coll.getDB().getName()).getCollection(coll.getName());
        const full = Object.assign({}, doc, { _version: 1, _updated_at: new Date(), _updated_by: user });
        c.insertOne(full);
        Versioning.changesOf(c).insertOne({ doc_id: doc._id, version: 1, at: full._updated_at, by: user,
                                            comment: "створення", changes: Versioning.diff({}, doc) });
      });
    } finally { session.endSession(); }
  },

  // Оновлення з будь-якими операторами ($set, $inc, $push ...) і записом змін у журнал
  update(coll, id, update, user, comment) {
    const session = coll.getDB().getMongo().startSession();
    let version;
    try {
      session.withTransaction(() => {
        const c = session.getDatabase(coll.getDB().getName()).getCollection(coll.getName());
        const before = c.findOne({ _id: id });
        if (!before) throw new Error("Документ " + id + " не знайдено");
        version = (before._version || 1) + 1;
        const upd = Object.assign({}, update);
        upd.$set = Object.assign({}, upd.$set, { _updated_at: new Date(), _updated_by: user });
        upd.$inc = Object.assign({}, upd.$inc, { _version: 1 });
        // Оптимістичне блокування: оновлюємо, лише якщо версія не змінилась
        const r = c.updateOne({ _id: id, _version: before._version }, upd);
        if (r.modifiedCount !== 1) throw new Error("Конфлікт версій документа " + id);
        const after = c.findOne({ _id: id });
        Versioning.changesOf(c).insertOne({ doc_id: id, version: version, at: after._updated_at, by: user,
                                            comment: comment || "", changes: Versioning.diff(before, after) });
      });
    } finally { session.endSession(); }
    return version;
  },

  // Стан документа на момент версії v: беремо поточний і скасовуємо зміни новіших версій
  at(coll, id, v) {
    const doc = coll.findOne({ _id: id });
    const newer = Versioning.changesOf(coll).find({ doc_id: id, version: { $gt: v } }).sort({ version: -1 }).toArray();
    newer.forEach(entry => entry.changes.forEach(ch => {
      if (ch.added) delete doc[ch.field]; else doc[ch.field] = ch.old;
    }));
    doc._version = v;
    return doc;
  },

  // Відкат до версії v — це теж нова версія (історія не переписується)
  rollback(coll, id, v, user) {
    const target = Versioning.at(coll, id, v);
    const current = coll.findOne({ _id: id });
    const $set = {}, $unset = {};
    Versioning.diff(current, target).forEach(ch => {
      if (ch.removed) $unset[ch.field] = ""; else $set[ch.field] = ch.new;
    });
    const upd = { $set };
    if (Object.keys($unset).length) upd.$unset = $unset;
    return Versioning.update(coll, id, upd, user, "відкат до версії " + v);
  },

  history(coll, id) {
    return Versioning.changesOf(coll).find({ doc_id: id }).sort({ version: 1 }).toArray().map(e => ({
      version: e.version, at: e.at.toLocaleString("uk-UA", { timeZone: "Europe/Kyiv" }), by: e.by, comment: e.comment,
      changes: e.changes.map(ch => ch.field + ": " + JSON.stringify(ch.old) + " → " + JSON.stringify(ch.new)).join("; ")
    }));
  }
};
