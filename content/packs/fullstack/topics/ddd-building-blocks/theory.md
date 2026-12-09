# DDD: будівельні блоки

Domain-Driven Design — підхід, у якому код **говорить мовою бізнесу**, а правила предметної області живуть у доменних обʼєктах, а не розкидані по контролерах і сервісах. Тактичні патерни — це набір «цеглинок» для такої моделі.

```mermaid
classDiagram
  class Order {
    <<Aggregate Root>>
    +id: OrderId
    -items: OrderLine[]
    -status
    +addItem(productId, price, qty)
    +place()
    +total() Money
  }
  class OrderLine {
    <<Entity>>
    productId
    qty
  }
  class Money {
    <<Value Object>>
    cents
    currency
    +add(Money) Money
  }
  class OrderRepository {
    <<Repository>>
    +get(id) Order
    +save(Order)
  }
  Order "1" *-- "*" OrderLine
  OrderLine --> Money
  OrderRepository ..> Order
```

| Блок | Суть | Ознака |
|---|---|---|
| **Value Object** | значення без ідентичності | рівні, якщо рівні поля; незмінний (`Money`, `Email`) |
| **Entity** | обʼєкт з ідентичністю | рівні, якщо рівні `id`; стан змінюється з часом |
| **Aggregate** | кластер обʼєктів з одним коренем | змінюється лише через корінь, зберігається цілком в одній транзакції |
| **Domain Service** | операція, що не належить одній сутності | переказ між двома рахунками |
| **Repository** | колекція агрегатів | `get(id)`, `save(aggregate)` — без SQL у домені |
| **Domain Event** | факт, що вже стався | `OrderPlaced` — у минулому часі |

## Спробуйте: Value Object проти примітивів

```ts run
class Money {
  private constructor(readonly cents: number, readonly currency: string) {
    Object.freeze(this);
  }
  static of(amount: number, currency: string) {
    return new Money(Math.round(amount * 100), currency);
  }
  add(other: Money) {
    if (other.currency !== this.currency) throw new Error('Currency mismatch');
    return new Money(this.cents + other.cents, this.currency);
  }
  equals(other: Money) {
    return this.cents === other.cents && this.currency === other.currency;
  }
}

console.log('float:', 0.1 + 0.2 === 0.3);
console.log('Money:', Money.of(0.1, 'UAH').add(Money.of(0.2, 'UAH')).equals(Money.of(0.3, 'UAH')));
try {
  Money.of(10, 'UAH').add(Money.of(10, 'USD'));
} catch (e) {
  console.log('Захист:', (e as Error).message);
}
```

> [!KEY] Інваріанти — всередині
> Правило «не можна додати товар в оформлене замовлення» живе в методі `order.addItem`, а не в контролері. Тоді його неможливо обійти: інших способів змінити замовлення просто немає.

## Сценарій використання (application service)

```steps
### Прийняти команду
`PlaceOrder { orderId }` приходить з контролера, черги чи CLI.
---
### Завантажити агрегат
`const order = await orders.get(orderId)` — репозиторій повертає повністю зібраний агрегат.
---
### Викликати доменний метод
`order.place()` — перевірки інваріантів і запис події `OrderPlaced` всередині агрегата.
---
### Зберегти
`await orders.save(order)` — один агрегат = одна транзакція.
---
### Опублікувати події
Після успішного збереження — `bus.publish(...order.pullEvents())`. Якщо збереження впало, подій немає.
```

> [!WARN] Анемічна модель
> Класи з публічними полями і «сервіси», що їх змінюють (`account.balance -= amount`), — це процедурний код у костюмі ООП. Правила дублюються, і будь-хто може записати від'ємний баланс.

## Межі агрегата

- Змінюйте за одну транзакцію **один** агрегат.
- Посилайтеся на інші агрегати **за id**, а не обʼєктом.
- Агрегат має бути настільки малим, наскільки дозволяють інваріанти.

## Як застосувати в проєкті

> [!PROJECT] Чекліст
> - Знайдіть примітиви з правилами (гроші, email, телефон, діапазон дат) — зробіть їх Value Objects.
> - Перенесіть перевірки з сервісів у методи сутностей; приберіть публічні сеттери.
> - Репозиторії повертають і зберігають агрегати цілком; SQL і ORM — лише в інфраструктурі.
> - Побічні дії (листи, інтеграції) запускайте з доменних подій після збереження.
