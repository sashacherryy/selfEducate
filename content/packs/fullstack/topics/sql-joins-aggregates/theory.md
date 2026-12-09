# SQL: зʼєднання та агрегації

Дані в реляційній базі розкладені по таблицях, щоб не дублюватися. JOIN збирає їх назад, а GROUP BY — згортає рядки в підсумки.

```mermaid
erDiagram
  customers ||--o{ orders : "робить"
  orders ||--|{ order_items : "містить"
  products ||--o{ order_items : "входить у"
  customers {
    int id PK
    text name
    text city
  }
  orders {
    int id PK
    int customer_id FK
    text status
    date created_at
  }
  order_items {
    int order_id FK
    int product_id FK
    int qty
    int price
  }
  products {
    int id PK
    text name
    text category
  }
```

## Типи JOIN

| JOIN | Що повертає | Типове питання |
|---|---|---|
| `INNER JOIN` | лише пари, що збіглися | «замовлення з іменами клієнтів» |
| `LEFT JOIN` | усі рядки зліва; справа NULL, якщо пари немає | «клієнти і їхні замовлення, навіть якщо їх немає» |
| `LEFT JOIN ... WHERE right.id IS NULL` | рядки зліва **без** пари (anti-join) | «клієнти без замовлень» |
| `CROSS JOIN` | усі комбінації | «кожен розмір × кожен колір» |

> [!WARN] Множення рядків
> JOIN «один до багатьох» розмножує рядки: клієнт із 2 замовленнями по 2 позиції дає 4 рядки. Після такого JOIN `count(*)` рахує позиції, а не замовлення — використовуйте `count(DISTINCT o.id)`.

## GROUP BY крок за кроком

```steps
### Зʼєднати
`FROM orders o JOIN order_items i ON i.order_id = o.id` — один рядок на позицію замовлення.
---
### Відфільтрувати рядки
`WHERE o.status = 'paid'` — до групування, працює з окремими рядками.
---
### Згрупувати
`GROUP BY o.customer_id` — рядки з однаковим клієнтом складаються в одну «купку».
---
### Порахувати
`sum(i.qty * i.price)`, `count(DISTINCT o.id)` — одне значення на групу.
---
### Відфільтрувати групи
`HAVING sum(i.qty * i.price) > 1000` — умова на агрегат, після групування.
```

> [!KEY] WHERE чи HAVING
> WHERE фільтрує **рядки** до групування, HAVING — **групи** після. Умову без агрегатів завжди ставте у WHERE: так менше даних іде в групування.

## Спробуйте

```sql run
CREATE TABLE orders (id int, customer text, total int);
INSERT INTO orders VALUES (1, 'Олена', 300), (2, 'Олена', 500), (3, 'Андрій', 200);

SELECT customer, count(*) AS orders, sum(total) AS spent, round(avg(total)) AS avg_check
FROM orders
GROUP BY customer
HAVING sum(total) > 250;
```

## Підзапити, CTE і віконні функції

```sql
WITH totals AS (                                   -- CTE: іменований підзапит
  SELECT customer_id, sum(total) AS spent FROM orders GROUP BY customer_id
)
SELECT * FROM totals WHERE spent > (SELECT avg(spent) FROM totals);
```

Віконна функція рахує по групі, **не згортаючи** рядки:

```sql
SELECT id, customer_id,
  row_number() OVER (PARTITION BY customer_id ORDER BY created_at DESC) AS n
FROM orders;          -- n = 1 — останнє замовлення кожного клієнта
```

## Як застосувати в проєкті

> [!PROJECT] Чекліст
> - Звіти й лічильники рахуйте в базі (`GROUP BY`), а не циклом у коді після вибірки всіх рядків.
> - Після JOIN «один до багатьох» перевіряйте, що лічите: `count(DISTINCT ...)`.
> - «Останній запис на групу» — `row_number()` або `DISTINCT ON`, а не N окремих запитів.
> - Складні запити розбивайте на CTE з промовистими назвами.
