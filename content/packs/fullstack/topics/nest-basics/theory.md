# NestJS: модулі, контролери, провайдери

NestJS — фреймворк для серверних застосунків на TypeScript. Він дає **структуру**: код ділиться на модулі, залежності передаються через **Dependency Injection (DI)**, а HTTP-шар відокремлено від бізнес-логіки.

```mermaid
flowchart TD
  App[AppModule] --> U[UsersModule]
  App --> O[OrdersModule]
  U --> UC[UsersController]
  U --> US[UsersService]
  O --> OC[OrdersController]
  O --> OS[OrdersService]
  OS -. "інжектить (UsersModule exports UsersService)" .-> US
```

## Три будівельні блоки

| Блок | Декоратор | Відповідальність |
|---|---|---|
| Модуль | `@Module({ imports, controllers, providers, exports })` | межа фічі, що назовні видно |
| Контролер | `@Controller('users')`, `@Get(':id')` | HTTP: маршрути, параметри, статуси |
| Провайдер | `@Injectable()` | бізнес-логіка, доступ до даних, інтеграції |

> [!KEY] Тонкий контролер
> Контролер лише перетворює HTTP на виклик сервісу і назад. Уся логіка — у сервісах: так її легко тестувати і перевикористати (у черзі, CLI, GraphQL).

## Як працює DI

```steps
### Реєстрація
`providers: [UsersService]` — модуль знає, як створити сервіс.
---
### Запит залежності
`constructor(private readonly users: UsersService)` — Nest читає тип параметра (через метадані TypeScript).
---
### Створення
Nest створює один екземпляр (singleton) і передає його всім, хто просить.
---
### Між модулями
Щоб сервіс бачили інші модулі, його треба додати в `exports`, а модуль-споживач має `imports: [UsersModule]`.
```

> [!WARN] Типова помилка
> «Nest can't resolve dependencies of OrdersService (?)» — сервіс не оголошено у providers, не експортовано з його модуля або модуль не імпортовано.

## Маршрути й параметри

```ts
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.users.findOne(id); // кине NotFoundException → 404
  }

  @Post()
  @HttpCode(201)
  create(@Body() dto: CreateUserDto) {
    return this.users.create(dto);
  }
}
```

Винятки `NotFoundException`, `BadRequestException`, `ConflictException` Nest перетворює на JSON-відповідь з потрібним статусом.

## Кастомні провайдери

`{ provide: 'CONFIG', useValue: {...} }`, `useFactory` з `inject`, `useClass` для заміни реалізації. Токен-рядок або `Symbol` інжектять через `@Inject('CONFIG')`.

## Як застосувати в проєкті

> [!PROJECT] Чекліст
> - Один модуль на предметну область; експортуйте лише те, що потрібно іншим.
> - Контролери без бізнес-логіки, сервіси без `req`/`res`.
> - Конфігурацію передавайте через провайдер (`ConfigModule` або `useFactory`), а не `process.env` по всьому коду.
> - Залежності від зовнішніх систем ховайте за інтерфейсом і токеном — легко замінити в тестах.
