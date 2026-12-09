# Браузерний JavaScript і Web APIs

React, Vue чи Svelte — це надбудови над кількома браузерними API: DOM, події, `fetch`, URL, сховища. Коли ви розумієте, що відбувається під капотом, легше налагоджувати фреймворк і писати невеликі інтерактивні сторінки взагалі без нього.

```mermaid
flowchart LR
  JS["Ваш JavaScript"] --> DOM["DOM: дерево елементів"]
  DOM --> Screen["Екран"]
  User["Користувач"] --> Events["Події: click, input, submit"] --> JS
  JS --> Fetch["fetch → сервер"] --> JS
  JS --> URL["URL і history"]
  JS --> Storage["localStorage / sessionStorage"]
```

## DOM: знайти й оновити

```ts
const list = document.querySelector<HTMLUListElement>('#todos')!;
const item = document.createElement('li');
item.dataset.id = '42';            // <li data-id="42">
item.textContent = title;          // безпечно: текст, не розмітка
item.classList.toggle('done', true);
list.append(item);
list.replaceChildren(...items);   // замінити весь вміст одним викликом
button.closest('li')?.dataset.id; // піднятись до найближчого предка
```

> [!WARN] innerHTML і XSS
> `el.innerHTML = userInput` виконає розмітку з вводу: `<img src=x onerror="вкрасти cookie">`. Для тексту користувача — лише `textContent`. Якщо потрібна розмітка з даними, будуйте елементи через `createElement` або шаблон `<template>`.

Кожна зміна DOM може змусити браузер перерахувати макет. Збирайте зміни разом (`replaceChildren`, `DocumentFragment`), а не додавайте сотню елементів по одному з читанням розмірів між ними.

## Події та спливання

```steps
### 1. Capturing
Подія йде від `window` вниз до елемента, на якому вона сталася. Обробники з `{ capture: true }` спрацьовують тут.
---
### 2. Target
Спрацьовують обробники на самому елементі (`event.target`).
---
### 3. Bubbling
Подія спливає вгору через усіх предків до `window`. Більшість обробників працюють саме на цьому етапі.
---
### 4. Дія за замовчуванням
Браузер переходить за посиланням, надсилає форму, ставить галочку — якщо ніхто не викликав `event.preventDefault()`.
```

Корисні опції `addEventListener`: `{ once: true }` — один раз, `{ passive: true }` — обробник обіцяє не викликати preventDefault (плавна прокрутка), `{ signal }` — зняти обробник через `AbortController`.

### Делегування

Замість обробника на кожному рядку — один на списку:

```ts
list.addEventListener('click', (event) => {
  const button = (event.target as Element).closest('button[data-action="remove"]');
  if (!button) return;
  const id = button.closest('li')!.dataset.id!;
  removeTodo(id);
});
```

Працює і для елементів, доданих пізніше, і займає менше памʼяті. `event.target` — де клікнули, `event.currentTarget` — де висить обробник.

## Форми в JavaScript

- `submit` на формі, а не `click` на кнопці: так спрацює і Enter у полі.
- `input` — кожне введення символу, `change` — після завершення зміни (втрата фокусу, вибір у select).
- `new FormData(form)` збирає всі поля з `name`; `Object.fromEntries(formData)` — у звичайний обʼєкт.

## fetch і помилки мережі

```ts
const res = await fetch('/api/orders', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(order),
});
if (!res.ok) throw new Error(`HTTP ${res.status}`); // 404 і 500 — не винятки!
const created = await res.json();
```

> [!KEY] Коли fetch кидає помилку
> Проміс `fetch` відхиляється **лише** коли відповіді немає зовсім: немає мережі, DNS, CORS, скасування. Статуси 4xx і 5xx — це звичайна відповідь: перевіряйте `res.ok` або `res.status`.

## AbortController: скасування

```ts
let controller: AbortController | null = null;
async function search(q: string) {
  controller?.abort();                 // скасувати попередній запит
  controller = new AbortController();
  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: controller.signal });
    render(await res.json());
  } catch (e) {
    if ((e as Error).name !== 'AbortError') showError(e);
  }
}
```

Без скасування повільна відповідь на старий запит «кава» може прийти після швидкої на «капучино» й перезаписати правильні результати. `AbortSignal.timeout(5000)` дає готовий сигнал з тайм-аутом.

## URL і URLSearchParams

```ts run
const url = new URL('https://shop.example/catalog?q=кава&tag=new&tag=sale&page=2');
console.log(url.searchParams.get('q'), url.searchParams.getAll('tag'), Number(url.searchParams.get('page')));
const params = new URLSearchParams({ q: 'зелений чай', category: 'tea' });
console.log(params.toString());
```

Фільтри, сортування й сторінку тримайте в адресі: посилання можна надіслати, кнопка «Назад» працює. `history.replaceState(null, '', '?' + params)` змінює адресу без перезавантаження, `pushState` — ще й додає крок в історію, а подія `popstate` повідомляє про «Назад».

## Сховища в браузері

| | localStorage | sessionStorage | cookie |
|---|---|---|---|
| Живе | доки не видалять | до закриття вкладки | до терміну дії |
| Обсяг | ~5 МБ на сайт | ~5 МБ | ~4 КБ |
| Йде на сервер | ні | ні | з кожним запитом |
| Для чого | налаштування, чернетки | стан кроку в майстрі | сесія (з `HttpOnly`) |

Зберігаються лише рядки: `JSON.stringify` / `JSON.parse`, а `parse` загортайте в `try/catch` — дані могли зіпсуватись або змінити формат. `setItem` кидає помилку, коли місце скінчилося або сховище заборонене (приватний режим, налаштування). Токени доступу в localStorage вразливі до XSS: сесію краще тримати в cookie з `HttpOnly`.

## Файли

```ts
const file = input.files?.[0];
if (file && file.size <= 2 * 1024 * 1024 && file.type.startsWith('image/')) {
  const body = new FormData();
  body.append('avatar', file);
  await fetch('/api/avatar', { method: 'POST', body }); // content-type multipart браузер поставить сам
}
```

Перевірка розміру й типу в браузері — для швидкої підказки. Сервер перевіряє вміст файлу заново: `file.type` береться з розширення і легко підробляється.

## Межа між браузером і сервером

Усе, що виконується в браузері, контролює користувач: код, змінні, запити видно в DevTools і можна змінити. Тому секретні ключі не потрапляють у клієнтський бандл, перевірка прав і цін — лише на сервері, а браузер відповідає за зручність: швидкі підказки, оптимістичний інтерфейс, кеш.

## Як застосувати в проєкті

> [!PROJECT] Чекліст
> - Текст від користувача — лише через `textContent` (у React це робить JSX; `dangerouslySetInnerHTML` — тривожний сигнал).
> - Списки з кнопками — делегування подій, а не обробник на кожному рядку.
> - Кожен `fetch` перевіряє `res.ok`, а запити, що можуть застаріти (пошук, автодоповнення), скасовуються через `AbortController`.
> - Фільтри й сторінка каталогу — в URL.
> - Чернетки форм — у localStorage з версією формату й `try/catch` навколо `JSON.parse`.
> - Перевірка файлів у браузері — для підказки, остаточна — на сервері.
