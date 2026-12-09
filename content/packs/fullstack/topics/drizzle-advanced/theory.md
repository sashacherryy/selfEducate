# Drizzle ORM: зʼєднання, звʼязки і складні запити

У Drizzle є два стилі: **SQL-подібний конструктор** (`select().from().innerJoin()`) — повний контроль і пласкі рядки, та **реляційні запити** (`db.query.x.findMany({ with })`) — вкладені обʼєкти одним запитом. Вибір залежить від того, яку форму даних потрібно отримати.

```mermaid
flowchart TB
  subgraph A["select + join: пласкі рядки"]
    direction LR
    A1["{ orderId: 101, customer: 'Олена' }"]
    A2["{ orderId: 102, customer: 'Олена' }"]
  end
  subgraph B["db.query + with: дерево"]
    direction LR
    B1["{ name: 'Олена', orders: [101, 102] }"]
  end
```

| Задача | Інструмент |
|---|---|
| Звіт, таблиця, агрегати, `GROUP BY` | `db.select({...}).from(...).leftJoin(...).groupBy(...)` |
| API віддає сутність із вкладеними списками | `db.query.customers.findMany({ with: { orders: true } })` |
| Нестандартний SQL (вікна, `FILTER`, CTE) | ``sql`...` `` у полях і `.as('alias')` для підзапитів |
| Вставити або оновити | `.onConflictDoUpdate({ target, set })` |

## Звʼязки для реляційних запитів

```ts
export const customersRelations = relations(customers, ({ many }) => ({
  orders: many(orders),
}));
export const ordersRelations = relations(orders, ({ one }) => ({
  customer: one(customers, { fields: [orders.customerId], references: [customers.id] }),
}));

const db = drizzle({ client, schema });            // таблиці + relations
await db.query.customers.findMany({
  columns: { id: true, name: true },
  with: { orders: { where: (o, { eq }) => eq(o.status, 'paid') } },
});
```

> [!KEY] Один запит, не N+1
> Реляційний запит Drizzle для PostgreSQL збирається в **один** SQL з підзапитами й JSON-агрегацією. `relations()` не створюють зовнішніх ключів у базі — це лише опис для запитів; FK задаються в схемі окремо (`.references()`).

## Агрегати з JOIN

```steps
### LEFT JOIN
`.from(customers).leftJoin(orders, eq(orders.customerId, customers.id))` — клієнти без замовлень теж лишаються.
---
### Рахувати по правій таблиці
`count(orders.id)` — для клієнта без замовлень дасть 0, а `count()` дав би 1.
---
### Умовна сума
``sql`coalesce(sum(${orders.total}) filter (where ${orders.status} = 'paid'), 0)` `` — сума лише оплачених.
---
### Групувати
`.groupBy(customers.id, customers.name)` — усі неагреговані поля з SELECT.
```

> [!WARN] mapWith
> `sum`, `avg`, `round` у PostgreSQL повертають `numeric`, який драйвер віддає **рядком**. Додавайте `.mapWith(Number)` до ``sql<number>`...` ``, інакше в API піде `"1430"`.

## Підзапит з віконною функцією

```ts
const ranked = db
  .select({
    id: orders.id,
    customerId: orders.customerId,
    rn: sql<number>`row_number() over (partition by ${orders.customerId} order by ${orders.createdAt} desc, ${orders.id} desc)`.as('rn'),
  })
  .from(orders)
  .as('ranked');

await db.select({ customerId: ranked.customerId, orderId: ranked.id }).from(ranked).where(eq(ranked.rn, 1));
```

## Keyset-пагінація

```ts
.where(cursor ? or(lt(orders.createdAt, cursor.createdAt),
                   and(eq(orders.createdAt, cursor.createdAt), lt(orders.id, cursor.id))) : undefined)
.orderBy(desc(orders.createdAt), desc(orders.id))
.limit(limit)
```

## Як застосувати в проєкті

> [!PROJECT] Чекліст
> - Для ендпоінтів із вкладеними даними — `db.query` з `with`, щоб не було N+1.
> - Для звітів — `select` з `groupBy`, числа з `numeric` через `.mapWith(Number)`.
> - Імпорти та синхронізації — `onConflictDoUpdate` замість «перевірити, потім вставити».
> - Стрічки й списки в API — keyset-курсор `(createdAt, id)` замість `offset`.
