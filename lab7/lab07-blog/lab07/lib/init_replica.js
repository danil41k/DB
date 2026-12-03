// Healthcheck контейнера mongo: ініціалізує набір реплік rs0 з одного вузла (потрібен для транзакцій)
// і повертає успіх лише тоді, коли вузол став PRIMARY.
try {
  rs.status();
} catch (e) {
  if (e.codeName !== "NotYetInitialized") throw e;
  rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "mongo:27017" }] });
}
if (!db.hello().isWritablePrimary) quit(1);
