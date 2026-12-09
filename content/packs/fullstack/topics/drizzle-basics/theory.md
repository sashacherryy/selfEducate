# Drizzle ORM: основи

Drizzle — це «SQL у TypeScript»: схема описується кодом, запити пишуться майже як SQL, а типи результатів виводяться автоматично. Магії мінімум — що бачите, те й виконується.

```mermaid
flowchart LR
  S["schema.ts<br/>pgTable(...)"] -->|drizzle-kit generate| M["migrations/0001.sql"]
  M -->|migrate| DB[(PostgreSQL)]
  S -->|типи| Q["db.select().from(products)"]
  Q -->|"SQL + параметри"| DB
  DB -->|"рядки → обʼєкти TS"| R["{ id: number; name: string }[]"]
```

## Схема

```ts
import { boolean, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

export const products = pgTable('products', {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull(),
  price: integer().notNull(),
  isActive: boolean('is_active').notNull().default(true),     // ключ TS ≠ назва колонки
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type Product = typeof products.$inferSelect;     // те, що читаємо
export type NewProduct = typeof products.$inferInsert;  // те, що вставляємо
```

> [!KEY] Назва колонки
> Ключ обʼєкта — це поле в TypeScript, а рядок у `boolean('is_active')` — колонка в базі. Якщо рядок не вказати, колонка матиме таку саму назву, як ключ (`isActive`).

## Запити — як SQL

| SQL | Drizzle |
|---|---|
| `SELECT id, name FROM products` | `db.select({ id: products.id, name: products.name }).from(products)` |
| `WHERE category = 'tea' AND price < 300` | `.where(and(eq(products.category, 'tea'), lt(products.price, 300)))` |
| `ORDER BY price DESC LIMIT 5` | `.orderBy(desc(products.price)).limit(5)` |
| `INSERT ... RETURNING *` | `db.insert(products).values({...}).returning()` |
| `UPDATE ... SET stock = stock + 5` | ``db.update(products).set({ stock: sql`${products.stock} + 5` })`` |
| `DELETE ... WHERE stock = 0` | `db.delete(products).where(eq(products.stock, 0))` |

## Спробуйте: Drizzle і PostgreSQL у браузері

```ts run
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';
import { desc, gt } from 'drizzle-orm';

const products = pgTable('products', {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull(),
  price: integer().notNull(),
});

const client = await PGlite.create();
await client.exec(`CREATE TABLE products (id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text NOT NULL, price int NOT NULL)`);
const db = drizzle({ client });

await db.insert(products).values([{ name: 'Сенча', price: 180 }, { name: 'Матча', price: 540 }, { name: 'Ассам', price: 150 }]);
const query = db.select().from(products).where(gt(products.price, 160)).orderBy(desc(products.price));
console.log(query.toSQL());   // SQL і параметри окремо
console.log(await query);
```

> [!WARN] sql`` проти sql.raw
> У шаблоні ``sql`... ${value}` `` значення стає **параметром** ($1) — це безпечно. `sql.raw(рядок)` вставляє текст як є — з даними користувача це SQL-ін'єкція.

## Транзакції

```steps
### Відкрити
`await db.transaction(async (tx) => { ... })` — усередині використовуйте `tx`, а не `db`.
---
### Перевірити й змінити
Умовний `update(...).where(gte(stock, qty)).returning()` — атомарно списати залишок.
---
### Відкотити
Будь-який `throw` (або `tx.rollback()`) скасовує всі зміни всередині транзакції.
---
### Зафіксувати
Якщо функція завершилась без помилки — Drizzle робить COMMIT.
```

## Як застосувати в проєкті

> [!PROJECT] Чекліст
> - Схема в одному місці (`schema.ts`), міграції — через `drizzle-kit generate`, переглянуті перед комітом.
> - Типи DTO виводьте з `$inferSelect` / `$inferInsert`, а не дублюйте руками.
> - Динамічні фільтри збирайте масивом умов і `and(...conditions)`.
> - Операції з кількома таблицями — в `db.transaction`, і всередині тільки `tx`.
