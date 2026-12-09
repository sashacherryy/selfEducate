# Тестування NestJS-застосунків

Nest створено з думкою про тести: DI дозволяє підмінити будь-яку залежність, не чіпаючи код. Головне — знати, **що** підмінювати на кожному рівні.

```mermaid
flowchart TB
  subgraph E2E["E2E: HTTP → увесь модуль"]
    direction LR
    C[Controller] --> S[Service] --> R[(Repository / БД)]
  end
  subgraph UNIT["Unit: один клас"]
    direction LR
    S2[Service] --> M[[мок репозиторію]]
  end
```

```chart
# Скільки тестів кожного типу зазвичай у проєкті
unit: шт.
Unit (сервіси, pipes, guards): 120
Інтеграційні (модуль + реальна БД): 35
E2E (HTTP через supertest): 15
```

## Unit: сервіс з моками

```ts
const repo = { findByEmail: vi.fn(), save: vi.fn() };
const moduleRef = await Test.createTestingModule({
  providers: [UsersService, { provide: USERS_REPO, useValue: repo }],
}).compile();
const service = moduleRef.get(UsersService);

repo.findByEmail.mockResolvedValue(null);
await service.register('Ann@X.io');
expect(repo.save).toHaveBeenCalledWith({ email: 'ann@x.io' });
```

> [!KEY] Правило
> В unit-тесті справжній лише той клас, що тестується. Усе, від чого він залежить, — `vi.fn()` або фейк. Перевіряйте **результат і взаємодії**, а не внутрішні поля.

## E2E: весь модуль через HTTP

```steps
### Зібрати модуль
`Test.createTestingModule({ imports: [AppModule] })` — та сама конфігурація, що в бою.
---
### Підмінити зовнішнє
`.overrideProvider(PaymentsGateway).useValue(fakeGateway)` — без мережі, платежів і листів.
---
### Підмінити guard за потреби
`.overrideGuard(JwtAuthGuard).useValue({ canActivate: (ctx) => { ctx.switchToHttp().getRequest().user = admin; return true; } })`.
---
### Запустити застосунок
`const app = moduleRef.createNestApplication(); await app.init();`
---
### Слати запити
`await request(app.getHttpServer()).post('/orders').send(dto).expect(201);`
```

> [!WARN] Пастка
> Не підмінюйте в e2e усе підряд: якщо замокано сервіс, тест перевіряє лише маршрутизацію. Мокайте **межі системи**: платіжки, пошту, сторонні API, час.

## Тестування guard/pipe окремо

Guard — звичайний клас: створіть його з потрібними залежностями й передайте фейковий `ExecutionContext` з `switchToHttp().getRequest()`, `getHandler()`, `getClass()`.

> [!TIP] Тест, що нічого не ловить
> Перевірте свій тест: зламайте код (межу, статус, перевірку) — тест має впасти. Якщо не падає, він дає хибну впевненість.

## Як застосувати в проєкті

> [!PROJECT] Чекліст
> - Сервіси покриті unit-тестами з моками репозиторіїв і клієнтів.
> - Для кожного модуля є e2e на основні сценарії: успіх, валідація (400), доступ (401/403), не знайдено (404).
> - Зовнішні системи замінені через `overrideProvider`, а не умовами `if (process.env.TEST)` у коді.
> - Хелпер `createTestApp()` в одному місці, щоб тести не дублювали налаштування.
