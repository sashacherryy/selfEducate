# SQL: вибірка даних

SQL — декларативна мова: ви описуєте, **який** результат потрібен, а PostgreSQL сам вирішує, як його отримати. Усі приклади нижче виконуються у справжньому PostgreSQL просто у вашому браузері.

## Анатомія запиту

```sql
SELECT name, price          -- які колонки
FROM products               -- з якої таблиці
WHERE category = 'tea'      -- які рядки
ORDER BY price DESC         -- у якому порядку
LIMIT 3;                    -- скільки
```

Пишемо в одному порядку, а база виконує в іншому. Це пояснює, чому псевдонім із `SELECT` не можна використати у `WHERE`, але можна в `ORDER BY`.

```steps
### FROM
Береться таблиця (або результат JOIN). Усі рядки.
---
### WHERE
Відкидаються рядки, для яких умова не `TRUE` (і `FALSE`, і `NULL` відкидаються).
---
### GROUP BY / HAVING
Рядки групуються, групи фільтруються (детально — у темі про агрегації).
---
### SELECT
Обчислюються вирази й псевдоніми (`price * 0.9 AS sale`).
---
### ORDER BY
Сортування — тут псевдоніми вже доступні.
---
### LIMIT / OFFSET
Береться потрібний шматок результату.
```

## Спробуйте

```sql run
CREATE TABLE products (id int PRIMARY KEY, name text, category text, price int);
INSERT INTO products VALUES
  (1, 'Сенча', 'tea', 180), (2, 'Ассам', 'tea', 150),
  (3, 'Кава Ефіопія', 'coffee', 420), (4, 'Кемекс', 'gear', 1200);

SELECT name, price, price * 0.9 AS sale
FROM products
WHERE category IN ('tea', 'coffee') AND price > 160
ORDER BY sale DESC;
```

## NULL — це «невідомо»

| Вираз | Результат |
|---|---|
| `NULL = NULL` | `NULL` (не TRUE!) |
| `NULL <> 5` | `NULL` |
| `NULL IS NULL` | `TRUE` |
| `TRUE AND NULL` | `NULL` |
| `TRUE OR NULL` | `TRUE` |
| `COALESCE(NULL, 'немає')` | `'немає'` |

> [!WARN] Класична пастка
> `WHERE phone = NULL` не поверне жодного рядка. Пишіть `WHERE phone IS NULL`. І `WHERE city <> 'Київ'` **не** поверне рядки, де `city` — NULL.

> [!KEY] AND сильніший за OR
> `a OR b AND c` означає `a OR (b AND c)`. Коли змішуєте AND і OR, завжди ставте дужки.

## Сторінки результату

`ORDER BY price DESC, id LIMIT 20 OFFSET 40` — третя сторінка по 20. Без `ORDER BY` порядок рядків **не гарантований**, тож сторінки можуть «перемішуватися». Друга колонка сортування (`id`) робить порядок однозначним, коли ціни однакові.

## Змінення даних

```sql
INSERT INTO products (id, name, category, price) VALUES (5, 'Матча', 'tea', 540) RETURNING *;
UPDATE products SET price = price * 9 / 10 WHERE category = 'coffee' RETURNING id, price;
DELETE FROM products WHERE price > 1000 RETURNING id;
```

`RETURNING` повертає змінені рядки — не треба робити окремий `SELECT`.

## Як застосувати в проєкті

> [!PROJECT] Чекліст
> - Вибирайте лише потрібні колонки замість `SELECT *` — менше даних і стабільніший контракт.
> - Для пагінації завжди `ORDER BY` з унікальним «тай-брейкером» (`id`).
> - Перевіряйте NULL через `IS NULL` / `COALESCE`, особливо у фільтрах «не дорівнює».
> - `UPDATE`/`DELETE` без `WHERE` — перевіряйте двічі; `RETURNING` зручний для відповіді API.
