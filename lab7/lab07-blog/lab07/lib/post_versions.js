// Версіонування постів (спільна логіка для mongosh-скриптів; у вебзастосунку те саме реалізовано в web_app/blog.py).
// Перед кожним редагуванням знімок редагованих полів (title, excerpt, content, tags, category) копіюється
// в колекцію post_versions, а в пості збільшується version. Обидві дії — в одній транзакції.

var EDITABLE = ["title", "excerpt", "content", "tags", "category"];

function editPost(postId, changes, editor, comment) {
  const session = db.getMongo().startSession();
  let newVersion;
  try {
    session.withTransaction(() => {
      const sdb = session.getDatabase(db.getName());
      const cur = sdb.posts.findOne({ _id: postId });
      if (!cur) throw new Error("Пост не знайдено");
      const snapshot = {};
      EDITABLE.forEach(f => { snapshot[f] = cur[f]; });
      const changed = Object.keys(changes).filter(f => JSON.stringify(cur[f]) !== JSON.stringify(changes[f]));
      if (changed.length === 0) { newVersion = cur.version; return; }
      sdb.post_versions.insertOne({ post_id: postId, version: cur.version, snapshot,
                                    edited_by: editor, edited_at: new Date(), comment: comment || "",
                                    changed_fields: changed });
      const r = sdb.posts.updateOne({ _id: postId, version: cur.version },           // оптимістичне блокування
        { $set: Object.assign({}, changes, { updated_at: new Date() }), $inc: { version: NumberInt(1) } });
      if (r.modifiedCount !== 1) throw new Error("Пост змінив хтось інший — повторіть редагування");
      newVersion = cur.version + 1;
    });
  } finally { session.endSession(); }
  return newVersion;
}

function restoreVersion(postId, version, editor) {
  const v = db.post_versions.findOne({ post_id: postId, version: version });
  if (!v) throw new Error("Версії " + version + " немає");
  return editPost(postId, v.snapshot, editor, "відновлено версію " + version);
}

function history(postId) {
  const cur = db.posts.findOne({ _id: postId }, { version: 1, updated_at: 1, title: 1 });
  return db.post_versions.find({ post_id: postId }).sort({ version: 1 }).toArray()
    .map(v => ({ version: v.version, title: v.snapshot.title, changed_next: v.changed_fields.join(", "),
                 edited_by: v.edited_by, comment: v.comment }))
    .concat([{ version: cur.version, title: cur.title, changed_next: "(поточна)", edited_by: "", comment: "" }]);
}
