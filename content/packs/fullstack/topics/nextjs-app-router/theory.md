# Next.js App Router: маршрути з файлів і серверні компоненти

Next.js — фреймворк над React: маршрутизація з файлової системи, рендер на сервері, стрімінг, кеш і API-ендпоінти в одному проєкті.

## Файли → маршрути

| Файл | URL | Роль |
|---|---|---|
| `app/page.tsx` | `/` | сторінка |
| `app/blog/[slug]/page.tsx` | `/blog/hello` | динамічний сегмент |
| `app/docs/[...path]/page.tsx` | `/docs/a/b` | catch-all |
| `app/(shop)/cart/page.tsx` | `/cart` | група маршрутів, у URL не входить |
| `app/api/users/route.ts` | `/api/users` | Route Handler (GET, POST…) |
| `layout.tsx` | — | спільна обгортка, не перемонтовується при навігації |
| `loading.tsx`, `error.tsx`, `not-found.tsx` | — | стани сегмента |

```mermaid
flowchart TD
  L[layout.tsx] --> T[template.tsx]
  T --> E["error.tsx (межа помилок)"]
  E --> LD["loading.tsx (Suspense)"]
  LD --> NF[not-found.tsx]
  NF --> P[page.tsx]
```

## Серверні й клієнтські компоненти

> [!KEY] За замовчуванням — сервер
> Компоненти в `app/` серверні: виконуються лише на сервері, можуть бути `async`, читати БД напряму, і **не потрапляють у JS-бандл** браузера. `'use client'` потрібен лише там, де є стан, ефекти, обробники подій чи браузерні API.

```steps
### 1. Запит
Браузер просить `/products/7`.
---
### 2. Серверні компоненти
Next виконує `layout` і `page` на сервері: `await db.product.find(7)` прямо в компоненті.
---
### 3. RSC payload + HTML
Результат — HTML для першого показу і компактний опис дерева (RSC payload).
---
### 4. Гідратація клієнтських острівців
У браузері оживають лише компоненти з `'use client'`: кнопка «У кошик», галерея.
```

> [!TIP] Межа клієнта
> `'use client'` позначає вхід у клієнтський світ: усе, що імпортує такий файл, теж іде в бандл. Тримайте клієнтські компоненти маленькими «листками» дерева й передавайте їм серверні дані через props.

## Параметри сторінки

У Next 15+ `params` і `searchParams` — **проміси**:

```tsx
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getPost(slug);
  if (!post) notFound();
  return <article><h1>{post.title}</h1></article>;
}
```

`notFound()` показує найближчий `not-found.tsx`, `redirect('/login')` — перенаправляє. Обидва працюють через виняток, тому не загортайте їх у `try/catch`.

## Route Handlers і middleware

```ts
// app/api/products/route.ts
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get('q') ?? '';
  return NextResponse.json(await search(q));
}
```

Middleware (`middleware.ts`, у Next 16 — `proxy.ts`) виконується **до** маршруту: перевірити сесію, переписати URL, додати заголовки. Обмежуйте його через `config.matcher`.

## Як застосувати в проєкті

> [!PROJECT] Чекліст
> - Сторінки й лейаути — серверні; `'use client'` лише для інтерактивних листків.
> - Дані завантажуйте в серверних компонентах, а не через `useEffect` на клієнті.
> - Для кожного динамічного сегмента: `not-found.tsx`, `loading.tsx`, `generateMetadata`.
> - Перевірку автентифікації робіть і в middleware (швидкий редирект), і на рівні даних (безпека).
