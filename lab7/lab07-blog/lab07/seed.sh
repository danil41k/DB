#!/bin/bash
# Одноразове наповнення бази: якщо в sportblog ще немає постів — створити колекції, індекси і дані.
# Повторно наповнити з нуля:  docker compose run --rm seed bash /lab07/seed.sh --force
URI="mongodb://mongo:27017/sportblog?replicaSet=rs0"
COUNT=$(mongosh "$URI" --quiet --eval 'db.posts.countDocuments()')
if [ "$COUNT" != "0" ] && [ "$1" != "--force" ]; then
  echo "База sportblog уже містить $COUNT постів — наповнення пропущено"
  exit 0
fi
for f in 01_schema.js 02_indexes.js 03_seed.js; do
  echo "=== $f"
  mongosh "$URI" --quiet --file "/lab07/$f" || exit 1
done
echo "Готово"
