// Повнотекстовий пошук з підтримкою української мови.
// MongoDB не має українського стемера (text-індекс підтримує лише ~15 мов), тому стемінг зроблено вручну:
//   1) нормалізація: нижній регістр, різні апострофи (' ’ ʼ `) прибираються, «м'язи» = «мязи»;
//   2) токенізація за літерами української абетки та цифрами, відкидаються стоп-слова;
//   3) легкий стемер: відкидається закінчення (відмінок/число), подвоєна кінцева приголосна стискається
//      (тренування → тренуван, тренуванні → тренуван, тренувань → тренуван);
//   4) основи слів зберігаються в масиві search_stems з multikey-індексом;
//   5) пошук — за префіксом основи (^основа), що використовує індекс; релевантність = кількість збігів.

var UkSearch = {
  STOP: new Set(["і", "й", "та", "а", "але", "або", "в", "у", "на", "з", "із", "зі", "до", "для", "по", "від", "при",
                 "після", "над", "під", "о", "об", "за", "що", "це", "як", "не", "чи", "все", "всі", "весь", "дня", "й"]),

  // закінчення від довших до коротших
  ENDINGS: ["ями", "ами", "ові", "еві", "ого", "ому", "ими", "іми", "ій", "ий", "ою", "ею", "их", "іх", "ах", "ях",
            "ом", "ем", "ів", "ей", "ам", "ям", "ь", "а", "я", "у", "ю", "і", "и", "о", "е", "є", "ї"],

  normalize(text) {
    return String(text || "").toLowerCase().replace(/['’ʼ`]/g, "").replace(/ё/g, "е");
  },

  tokens(text) {
    return UkSearch.normalize(text).split(/[^a-zа-щьюяєіїґ0-9]+/).filter(w => w.length > 1 && !UkSearch.STOP.has(w));
  },

  stem(word) {
    let w = word;
    for (const e of UkSearch.ENDINGS) {
      if (w.length - e.length >= 3 && w.endsWith(e)) { w = w.slice(0, -e.length); break; }
    }
    if (w.length > 3 && w[w.length - 1] === w[w.length - 2]) w = w.slice(0, -1);   // тренуванн → тренуван
    return w;
  },

  stems(text) {
    return [...new Set(UkSearch.tokens(text).map(UkSearch.stem))];
  },

  // Заповнює поле search_stems у колекції з указаних полів і створює індекс
  build(coll, fields) {
    coll.find().forEach(doc => {
      const text = fields.map(f => [].concat(doc[f] || []).join(" ")).join(" ");
      coll.updateOne({ _id: doc._id }, { $set: { search_stems: UkSearch.stems(text) } });
    });
    coll.createIndex({ search_stems: 1 }, { name: "idx_" + coll.getName() + "_stems" });
  },

  escape(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); },

  // Пошук: повертає документи, впорядковані за кількістю знайдених слів запиту
  search(coll, query, projection) {
    const q = UkSearch.stems(query);
    if (q.length === 0) return [];
    return coll.aggregate([
      { $match: { search_stems: { $in: q.map(s => new RegExp("^" + UkSearch.escape(s))) } } },
      { $addFields: { score: { $size: { $filter: { input: q, as: "q", cond: {
          $anyElementTrue: [{ $map: { input: "$search_stems", as: "s",
                                      in: { $eq: [{ $indexOfCP: ["$$s", "$$q"] }, 0] } } }] } } } } } },
      { $sort: { score: -1, _id: 1 } },
      { $project: Object.assign({ score: 1 }, projection || {}) }
    ]).toArray();
  }
};
