# TypeScript: типи, що ловлять помилки до запуску

TypeScript — це JavaScript плюс статичні типи, які **повністю зникають після компіляції**. Типи — це документація, яку перевіряє компілятор.

> [!KEY] Головна ідея
> Описуйте **форму даних** (інтерфейси, типи-обʼєднання), а не кожну змінну. Решту TypeScript виведе сам.

## Базові інструменти

| Конструкція | Приклад | Коли |
|---|---|---|
| Примітиви | `string`, `number`, `boolean` | завжди |
| Масив, кортеж | `string[]`, `[number, number]` | списки, пари |
| Обʼєкт | `interface User { id: number; name: string }` | моделі |
| Обʼєднання | `'idle' \| 'loading' \| 'error'` | скінченні стани |
| Опційне поле | `email?: string` | може бути відсутнім |
| `unknown` | дані ззовні (JSON, API) | спершу перевір, потім використовуй |

## Звуження типу (narrowing)

```mermaid
flowchart TD
  U["value: string | number | null"] --> A{"value === null?"}
  A -- так --> N[null]
  A -- ні --> B{"typeof value === 'string'?"}
  B -- так --> S["string: value.toUpperCase()"]
  B -- ні --> M["number: value.toFixed(2)"]
```

Після перевірки `typeof`, `in`, `instanceof` або порівняння з літералом компілятор знає точний тип у гілці.

## Дискриміноване обʼєднання

```ts run
type Result =
  | { ok: true; value: number }
  | { ok: false; error: string };

function show(r: Result): string {
  return r.ok ? `значення ${r.value}` : `помилка: ${r.error}`;
}
console.log(show({ ok: true, value: 42 }));
console.log(show({ ok: false, error: 'немає мережі' }));
```

Поле-дискримінатор (`ok`, `type`, `status`) — найкорисніший патерн TypeScript: так моделюють стани запитів, події, екшени Redux.

> [!WARN] `any` вимикає перевірку
> `any` заразний: усе, що з ним стикається, теж стає `any`. Для невідомих даних беріть `unknown` і звужуйте.

## Функції та дженерики

```ts
function first<T>(items: T[]): T | undefined {
  return items[0];
}
const n = first([1, 2, 3]); // number | undefined
```

Дженерик — це параметр-тип: функція працює з будь-яким `T`, зберігаючи звʼязок між входом і виходом.

## Як застосувати в проєкті

> [!PROJECT] Чекліст
> - Увімкніть `"strict": true` у `tsconfig.json` — без нього половина перевірок вимкнена.
> - Відповіді API типізуйте як `unknown` і валідуйте (zod) на межі системи.
> - Стани UI та запитів моделюйте дискримінованими обʼєднаннями замість кількох boolean.
> - Спільні типи між фронтендом і бекендом виносьте в окремий пакет або генеруйте з контракту.
