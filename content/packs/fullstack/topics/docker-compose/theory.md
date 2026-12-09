# Docker Compose: увесь стек однією командою

Compose описує кілька контейнерів, їхні мережі, томи й залежності в одному YAML-файлі. `docker compose up` піднімає базу, бекенд і фронтенд разом — однаково в кожного розробника.

```mermaid
flowchart LR
  subgraph net["мережа проєкту (DNS за іменами сервісів)"]
    web["web<br/>Next.js :3000"] -->|"http://api:4000"| api["api<br/>NestJS :4000"]
    api -->|"postgres://db:5432"| db[("db<br/>PostgreSQL")]
  end
  host(("ваш браузер")) -->|"localhost:3000"| web
  db --- vol[("volume pgdata")]
```

> [!KEY] Імʼя сервісу = адреса
> Усередині мережі Compose контейнери знаходять один одного **за іменем сервісу**: `postgres://app:secret@db:5432/app`. `localhost` у контейнері — це сам контейнер, а не ваш компʼютер.

## Анатомія compose.yaml

```yaml
services:
  db:
    image: postgres:17
    environment:
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}   # з .env поруч із файлом
    volumes:
      - pgdata:/var/lib/postgresql/data          # дані переживуть перезапуск
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres"]
      interval: 5s
      retries: 10

  api:
    build: ./api
    environment:
      DATABASE_URL: postgres://postgres:${POSTGRES_PASSWORD}@db:5432/postgres
    ports:
      - "4000:4000"                               # хост:контейнер
    depends_on:
      db:
        condition: service_healthy                # чекати, доки база реально готова

volumes:
  pgdata:
```

## Що відбувається при `docker compose up`

```steps
### Мережа
Створюється мережа проєкту — усі сервіси бачать одне одного за іменами.
---
### Томи
Створюються named volumes (`pgdata`), якщо їх ще немає. Наявні дані зберігаються.
---
### База
Стартує `db`. Healthcheck раз на кілька секунд запускає `pg_isready`.
---
### Очікування
`api` чекає статусу `healthy` у `db` — а не просто «процес запущено».
---
### Застосунок
Стартує `api`, потім `web`. Логи всіх сервісів — `docker compose logs`.
```

> [!WARN] depends_on без condition
> Звичайний `depends_on: [db]` чекає лише **запуску** контейнера, не готовності PostgreSQL. API може впасти з «connection refused». Додавайте `healthcheck` і `condition: service_healthy`.

| Команда | Що робить |
|---|---|
| `docker compose up -d --build` | зібрати образи й запустити все у фоні |
| `docker compose ps` | стан сервісів і healthcheck |
| `docker compose logs api` | логи одного сервісу |
| `docker compose exec db psql -U postgres` | команда всередині запущеного сервісу |
| `docker compose down` | зупинити й видалити контейнери (томи лишаються) |
| `docker compose down -v` | **і видалити томи** — дані бази зникнуть |

## Як застосувати в проєкті

> [!PROJECT] Чекліст
> - `compose.yaml` у корені: `git clone` + `docker compose up` = робоче оточення.
> - Паролі — через `.env` (у `.gitignore`) і `${VAR}`, а не прямо у файлі.
> - Healthcheck для бази, `condition: service_healthy` для залежних сервісів.
> - Міграції — окремий одноразовий сервіс, від якого API залежить через `service_completed_successfully`.
> - Порти бази назовні відкривайте лише для локальної розробки.
