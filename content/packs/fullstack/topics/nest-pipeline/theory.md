# Конвеєр запиту в NestJS

Кожен запит проходить фіксований ланцюжок. Якщо памʼятати цей порядок, легко вирішити, **куди** класти код: перевірку прав, валідацію, логування, формат помилок.

```mermaid
flowchart LR
  R([Запит]) --> M[Middleware]
  M --> G{Guards}
  G -- "false" --> F403[403 Forbidden]
  G -- "true" --> I1[Interceptors: до]
  I1 --> P[Pipes]
  P --> H[Handler]
  H --> I2[Interceptors: після]
  I2 --> OK([Відповідь])
  P -. "виняток" .-> EF[Exception filters]
  H -. "виняток" .-> EF
  EF --> ERR([JSON помилки])
```

| Шар | Питання, на яке відповідає | Типові приклади |
|---|---|---|
| Guard | **Чи можна** виконати цей маршрут? | автентифікація, ролі, API-ключ |
| Interceptor | Що зробити **до і після** обробника? | логування часу, обгортка `{ data }`, кеш, таймаут |
| Pipe | Чи **коректні** вхідні дані, і як їх перетворити? | zod-валідація, `ParseIntPipe`, значення за замовчуванням |
| Exception filter | Як **показати** помилку клієнту? | єдиний формат, приховування деталей 500 |

> [!KEY] Як запамʼятати
> «**Г**ість **І**де **П**о **Х**олу»: Guard → Interceptor → Pipe → Handler. Фільтри ловлять усе, що вилетіло дорогою.

## Pipe: валідація через zod

```ts
export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly schema: ZodType) {}
  transform(value: unknown) {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        errors: result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      });
    }
    return result.data; // уже очищене й приведене значення
  }
}

@Post()
create(@Body(new ZodValidationPipe(CreateUserSchema)) dto: CreateUser) { … }
```

Схема одночасно і валідує, і дає тип: `type CreateUser = z.infer<typeof CreateUserSchema>`.

## Guard: доступ і ролі

```steps
### Позначити маршрут
`@Roles('admin')` = `SetMetadata('roles', ['admin'])` — кладе метадані на метод.
---
### Прочитати метадані
У guard: `reflector.getAllAndOverride('roles', [ctx.getHandler(), ctx.getClass()])` — спершу метод, потім клас.
---
### Перевірити користувача
`ctx.switchToHttp().getRequest().user` — його заповнив попередній guard автентифікації.
---
### Вирішити
`true` — пропустити; `false` — Nest поверне 403; або кинути `UnauthorizedException` (401), якщо користувача немає взагалі.
```

> [!WARN] 401 чи 403
> 401 — «я не знаю, хто ти» (немає або невалідний токен). 403 — «знаю, але не можна». Guard, що повертає `false`, завжди дає 403.

## Interceptor: до і після

```ts
intercept(ctx: ExecutionContext, next: CallHandler) {
  const started = Date.now();                 // до обробника
  return next.handle().pipe(
    map((data) => ({ data })),                // після: змінити відповідь
    tap(() => log(Date.now() - started)),     // після: побічний ефект
  );
}
```

## Глобально чи локально

- `@UseGuards(X)` на методі чи класі — локально.
- `{ provide: APP_GUARD, useClass: AuthGuard }` у модулі — глобально **і з DI** (може інжектити сервіси).
- `app.useGlobalGuards(new X())` — глобально, але без DI з контейнера.

Глобальний guard + декоратор `@Public()` — стандартний підхід «закрито за замовчуванням».

## Як застосувати в проєкті

> [!PROJECT] Чекліст
> - Увесь вхід (body, query, params) валідуйте pipe-ами; у сервіс потрапляють лише перевірені дані.
> - Автентифікацію ставте глобально (`APP_GUARD`) і відкривайте маршрути явно через `@Public()`.
> - Один глобальний exception filter: єдиний формат помилок, без stack trace і тексту внутрішніх помилок для клієнта.
> - Логування часу, кореляційний id, обгортку відповіді — в interceptor, а не в кожен контролер.
