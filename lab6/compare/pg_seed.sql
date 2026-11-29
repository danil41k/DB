-- Порівняльний аналіз (крок 20). Реляційна модель: схема таблиць з лабораторної №4 (postgres/01_create_tables.sql).
-- Дані генеруються формулами від номера рядка — у MongoDB (mongo_seed.js) генеруються ТІ САМІ дані.
\set ON_ERROR_STOP on
\timing off
SET client_min_messages = warning;

TRUNCATE attendance, training_sessions, member_memberships, memberships, trainers, members, equipment RESTART IDENTITY CASCADE;

INSERT INTO trainers (first_name, last_name, specialization, phone, salary) VALUES
('Сергій','Бойко','Фітнес','0671111111',25000), ('Руслан','Демчук','Бокс','0672222222',28000),
('Олена','Лісова','Йога','0673333333',23000), ('Марина','Козак','Пілатес','0674444444',22000),
('Антон','Ковчук','Кросфіт','0675555555',30000), ('Віктор','Гуменюк','Кардіо','0676666666',24000),
('Дмитро','Паламарчук','TRX','0677777777',26000), ('Катерина','Мороз','Стретчинг','0678888888',21000),
('Ігор','Шпак','Пауерліфтинг','0679999999',32000), ('Богдан','Ткачук','Бодібілдинг','0671231234',29000);

INSERT INTO memberships (membership_name, duration_months, price) VALUES
('Місячний',1,800), ('Квартальний',3,2100), ('Піврічний',6,3900), ('Річний',12,7200), ('VIP Місяць',1,1500),
('VIP Квартал',3,4200), ('VIP Півроку',6,8100), ('VIP Рік',12,15000), ('Студентський',1,600), ('Ранковий',1,500);

-- 20 000 учасників
INSERT INTO members (first_name, last_name, birth_date, phone, email, registration_date)
SELECT (ARRAY['Іван','Олег','Марія','Юлія','Андрій','Максим','Оксана','Тарас','Назар','Ірина',
              'Софія','Богдан','Анна','Дмитро','Олена','Віктор','Катерина','Роман','Наталія','Павло'])[i % 20 + 1],
       (ARRAY['Петренко','Савчук','Коваль','Гнатюк','Мельник','Левицький','Романюк','Шевчук','Климчук','Сидорук',
              'Ткачук','Бойко','Кравчук','Мороз','Лисенко','Онищук','Поліщук','Юхимчук','Зінчук','Марчук'])[(i * 7) % 20 + 1],
       DATE '1975-01-01' + (i * 97) % 12000,
       '05' || lpad(i::text, 8, '0'),
       'm' || i || '@club.ua',
       DATE '2024-01-01' + (i * 13) % 1060
FROM generate_series(1, 20000) AS i;

-- 1–3 абонементи на учасника (≈ 40 000)
INSERT INTO member_memberships (member_id, membership_id, start_date, end_date)
SELECT m.member_id, p.membership_id, s.start_date, (s.start_date + make_interval(months => p.duration_months))::date
FROM members m
CROSS JOIN LATERAL generate_series(0, m.member_id % 3) AS j
JOIN memberships p ON p.membership_id = 1 + (m.member_id * 3 + j * 7) % 10
CROSS JOIN LATERAL (SELECT m.registration_date + j * 120 AS start_date) s
ORDER BY m.member_id, j;

-- 3 000 тренувань
INSERT INTO training_sessions (trainer_id, session_name, session_date, start_time, end_time, max_participants)
SELECT 1 + s % 10, 'Тренування №' || s, DATE '2025-01-01' + s % 700,
       TIME '08:00' + make_interval(hours => s % 12), TIME '09:00' + make_interval(hours => s % 12), 40
FROM generate_series(1, 3000) AS s;

-- 10–40 відвідувачів на тренування (≈ 75 000 записів attendance)
INSERT INTO attendance (member_id, session_id)
SELECT 1 + (s * 131 + q * 7919) % 20000, s
FROM generate_series(1, 3000) AS s
CROSS JOIN LATERAL generate_series(0, 9 + s % 31) AS q
ORDER BY s, q;

-- Індекс на FK member_memberships.member_id (PostgreSQL не створює його автоматично) і на дату тренування
CREATE INDEX IF NOT EXISTS idx_mm_member ON member_memberships (member_id);
CREATE INDEX IF NOT EXISTS idx_ts_date ON training_sessions (session_date);
ANALYZE;

SELECT 'members' AS "таблиця", count(*) AS "рядків" FROM members
UNION ALL SELECT 'member_memberships', count(*) FROM member_memberships
UNION ALL SELECT 'training_sessions', count(*) FROM training_sessions
UNION ALL SELECT 'attendance', count(*) FROM attendance;
