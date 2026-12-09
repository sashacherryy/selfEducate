# SQL: проєктування схеми

Добра схема — це правила, які база **не дасть порушити**, навіть якщо в коді баг. Обмеження (constraints) дешевші за будь-яку перевірку в застосунку: вони працюють для всіх клієнтів, міграцій і ручних запитів.

```mermaid
erDiagram
  users ||--o{ posts : "пише"
  posts ||--o{ post_tags : ""
  tags ||--o{ post_tags : ""
  users {
    int id PK
    text email UK
  }
  posts {
    int id PK
    int author_id FK
    text title
  }
  post_tags {
    int post_id PK
    int tag_id PK
  }
  tags {
    int id PK
    text name UK
  }
```

## Інструменти

| Обмеження | Що гарантує | Приклад |
|---|---|---|
| `PRIMARY KEY` | унікальний ідентифікатор рядка | `id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY` |
| `NOT NULL` | значення є завжди | `email text NOT NULL` |
| `UNIQUE` | немає дублікатів | `UNIQUE (order_id, product)` |
| `CHECK` | значення в межах правил | `CHECK (price > 0)` |
| `REFERENCES` | посилання на існуючий рядок | `author_id int REFERENCES users ON DELETE CASCADE` |
| `DEFAULT` | значення, якщо не передали | `created_at timestamptz NOT NULL DEFAULT now()` |

> [!KEY] Типи даних
> Гроші — `numeric(12,2)` або цілі копійки, **ніколи** `float`. Час — `timestamptz`. Ідентифікатори — `GENERATED ... AS IDENTITY` замість старого `serial`.

## Що робити при видаленні батька

| ON DELETE | Що станеться з дочірніми рядками | Коли |
|---|---|---|
| `RESTRICT` / `NO ACTION` (типово) | видалення батька заборонене | замовлення клієнта: історію не можна губити |
| `CASCADE` | видаляються разом | коментарі до поста, позиції замовлення |
| `SET NULL` | посилання стає NULL | автор статті видалений, стаття лишається |

## Багато-до-багатьох

Пост має багато тегів, тег — багато постів. Замість рядка `'sql,db,tips'` — таблиця звʼязків `post_tags (post_id, tag_id)` із **складеним первинним ключем**: так дублікат неможливий, а пошук «пости з тегом X» використовує індекс.

> [!WARN] Список у рядку
> `tags text` = `'sql,db'` не дає ні зовнішніх ключів, ні унікальності, ні нормального пошуку. Це майже завжди помилка проєктування.

## Безпечна міграція

```steps
### Додати колонку як nullable
`ALTER TABLE users ADD COLUMN phone text;` — миттєво, старий код не ламається.
---
### Писати в неї з нового коду
Деплой застосунку, який заповнює `phone` для нових записів.
---
### Заповнити старі рядки
`UPDATE users SET phone = '' WHERE phone IS NULL;` — частинами, якщо таблиця велика.
---
### Зробити обовʼязковою
`ALTER TABLE users ALTER COLUMN phone SET NOT NULL;`
```

Для колонки з константним `DEFAULT` PostgreSQL робить `ADD COLUMN ... NOT NULL DEFAULT ...` миттєво, без перезапису таблиці.

## Спробуйте

```sql run
CREATE TABLE products (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL UNIQUE,
  price numeric(10,2) NOT NULL CHECK (price > 0)
);
INSERT INTO products (name, price) VALUES ('Сенча', 180.50) RETURNING *;
INSERT INTO products (name, price) VALUES ('Безкоштовний', 0); -- впаде на CHECK
```

## Як застосувати в проєкті

> [!PROJECT] Чекліст
> - Кожне бізнес-правило «не може бути» має відповідне обмеження в схемі.
> - Зовнішні ключі мають свідомо вибрані `ON DELETE`.
> - Гроші — `numeric` або цілі копійки; час — `timestamptz`.
> - Міграції на живій базі — у кілька кроків, без довгих блокувань.
