-- Порівняльний аналіз (крок 20): замір часу типових операцій спортклубу в PostgreSQL.
-- Кожен запит виконується 50 разів на сервері (EXECUTE у циклі), результат — середній час, мс.
\set ON_ERROR_STOP on
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION pg_temp.bench(q text, n int DEFAULT 50) RETURNS numeric AS $$
DECLARE t0 timestamptz; i int;
BEGIN
  EXECUTE q;                                    -- прогрів
  t0 := clock_timestamp();
  FOR i IN 1..n LOOP EXECUTE q; END LOOP;
  RETURN round((extract(epoch FROM clock_timestamp() - t0) * 1000 / n)::numeric, 3);
END $$ LANGUAGE plpgsql;

-- Реєстрація учасника з двома абонементами: 3 INSERT в одній транзакції, COMMIT після кожного учасника
CREATE OR REPLACE PROCEDURE pg_temp.register_members(n int) AS $$
DECLARE i int; mid int;
BEGIN
  FOR i IN 1..n LOOP
    INSERT INTO members (first_name, last_name, birth_date, phone, email)
    VALUES ('Новий', 'Учасник', DATE '2000-01-01', '09' || lpad(i::text, 8, '0'), 'new' || i || '@club.ua')
    RETURNING member_id INTO mid;
    INSERT INTO member_memberships (member_id, membership_id, start_date, end_date) VALUES
      (mid, 1, DATE '2026-12-01', DATE '2027-01-01'), (mid, 9, DATE '2027-01-01', DATE '2027-02-01');
    COMMIT;
  END LOOP;
END $$ LANGUAGE plpgsql;

CREATE TEMP TABLE results (id text, operation text, ms numeric);

INSERT INTO results VALUES
('RTT', 'Порожній запит (накладні витрати виміру)', pg_temp.bench('SELECT 1')),
('Q1', 'Картка учасника з абонементами', pg_temp.bench($q$
  SELECT m.member_id, m.first_name, m.last_name, ms.membership_name, ms.price, mm.start_date, mm.end_date
  FROM members m
  JOIN member_memberships mm ON mm.member_id = m.member_id
  JOIN memberships ms        ON ms.membership_id = mm.membership_id
  WHERE m.member_id = 12345 $q$)),
('Q2', 'Виручка за типами абонементів', pg_temp.bench($q$
  SELECT ms.membership_name, count(*) AS sold, sum(ms.price) AS revenue
  FROM member_memberships mm JOIN memberships ms ON ms.membership_id = mm.membership_id
  GROUP BY ms.membership_name ORDER BY revenue DESC $q$)),
('Q3', 'Топ-5 тренерів за відвідуваннями (жовтень 2026)', pg_temp.bench($q$
  SELECT t.trainer_id, t.first_name || ' ' || t.last_name AS trainer, count(a.attendance_id) AS visits
  FROM training_sessions ts
  JOIN trainers t   ON t.trainer_id = ts.trainer_id
  JOIN attendance a ON a.session_id = ts.session_id
  WHERE ts.session_date BETWEEN '2026-10-01' AND '2026-10-31'
  GROUP BY t.trainer_id ORDER BY visits DESC LIMIT 5 $q$)),
('Q4', 'Список учасників тренування', pg_temp.bench($q$
  SELECT m.first_name, m.last_name, m.phone
  FROM attendance a JOIN members m ON m.member_id = a.member_id
  WHERE a.session_id = 1500 $q$)),
('Q5', 'Історія відвідувань учасника', pg_temp.bench($q$
  SELECT ts.session_date, ts.session_name, t.last_name
  FROM attendance a
  JOIN training_sessions ts ON ts.session_id = a.session_id
  JOIN trainers t ON t.trainer_id = ts.trainer_id
  WHERE a.member_id = 777 ORDER BY ts.session_date $q$));

-- W1: 200 реєстрацій (у циклі з COMMIT), середній час на одного учасника
DO $$ BEGIN END $$;
SELECT clock_timestamp() AS w_start \gset
CALL pg_temp.register_members(200);
INSERT INTO results SELECT 'W1', 'Реєстрація учасника + 2 абонементи (запис)',
  round((extract(epoch FROM clock_timestamp() - :'w_start'::timestamptz) * 1000 / 200)::numeric, 3);
DELETE FROM members WHERE email LIKE 'new%@club.ua';   -- абонементи видаляються каскадно

-- Обсяг даних разом з індексами
INSERT INTO results SELECT 'SIZE', 'Обсяг даних з індексами, МБ',
  round(sum(pg_total_relation_size(c))::numeric / 1024 / 1024, 2)
FROM unnest(ARRAY['members', 'memberships', 'member_memberships', 'trainers', 'training_sessions', 'attendance']::regclass[]) AS c;

SELECT id AS "№", operation AS "операція", ms AS "PostgreSQL, мс / МБ" FROM results
ORDER BY CASE WHEN id = 'RTT' THEN 0 WHEN id = 'SIZE' THEN 9 ELSE 1 END, id;

-- Результати для зведеної таблиці (читає mongo_bench.js)
\t on
\a
\o /results/pg_results.json
SELECT json_object_agg(id, ms) FROM results;
\o
