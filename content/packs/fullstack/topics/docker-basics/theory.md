# Docker: образи й контейнери

Docker пакує застосунок разом з оточенням (ОС-бібліотеки, Node, залежності) в **образ**. З образу запускається **контейнер** — ізольований процес. «У мене працює» перестає бути проблемою: працює однаково на ноутбуці, в CI і на сервері.

> [!TIP] Як тут перевіряється
> Docker у браузері не запускається, тому завдання перевіряються так, як їх перевіряв би рев'юер: структура Dockerfile, порядок шарів, прапорці команд.

```mermaid
flowchart LR
  D["Dockerfile<br/>(рецепт)"] -->|docker build -t api:1.0 .| I["Образ api:1.0<br/>(шари, лише читання)"]
  I -->|docker run| C1["Контейнер 1<br/>(процес + свій шар запису)"]
  I -->|docker run| C2["Контейнер 2"]
  I -->|docker push| R[("Registry")]
```

| Поняття | Аналогія | Команди |
|---|---|---|
| Образ | клас / інсталятор | `docker build`, `docker images`, `docker pull` |
| Контейнер | обʼєкт / запущена програма | `docker run`, `docker ps`, `docker stop`, `docker logs` |
| Volume | зовнішній диск | `-v pgdata:/var/lib/postgresql/data` |
| Порт | дірка в ізоляції | `-p 8080:80` (хост:контейнер) |

## Шари і кеш

Кожна інструкція `RUN`, `COPY`, `ADD` створює шар. Якщо інструкція і її вхідні файли не змінилися — Docker бере шар із кешу. Як тільки один шар змінився, **усі наступні** перебудовуються.

```steps
### FROM node:22-alpine
Базовий образ — береться з кешу.
---
### COPY package.json package-lock.json ./
Змінюється лише коли змінюються залежності.
---
### RUN npm ci
Найдовший крок. Завдяки попередньому шару — у кеші, поки package-lock.json той самий.
---
### COPY . .
Змінюється при кожній правці коду — тому стоїть **після** встановлення залежностей.
---
### CMD ["node", "dist/main.js"]
Що запустити в контейнері. JSON-форма: процес отримує сигнали (Ctrl+C, docker stop) напряму.
```

> [!KEY] Правило порядку
> Від того, що змінюється рідко, до того, що змінюється часто. Спочатку маніфести залежностей і `npm ci`, потім код.

```chart
# Розмір образу Node-застосунку (приблизно)
unit: МБ
node:22 (повний): 1100
node:22-slim: 240
node:22-alpine: 160
multi-stage на alpine: 180
```

## Multi-stage: збираємо в одному образі, запускаємо в іншому

```dockerfile
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
USER node
CMD ["node", "dist/main.js"]
```

У фінальному образі немає TypeScript, тестів, devDependencies і вихідного коду — менше розмір і менше вразливостей.

> [!WARN] Безпека
> - Не запускайте від root: `USER node`.
> - Не копіюйте `.env`, `.git`, `node_modules` — додайте їх у `.dockerignore`.
> - Не використовуйте тег `latest` у FROM — фіксуйте версію.

## Як застосувати в проєкті

> [!PROJECT] Чекліст
> - Dockerfile з multi-stage, фіксованою версією базового образу і `USER node`.
> - `.dockerignore` з `node_modules`, `.git`, `.env*`, `dist`.
> - Залежності встановлюються до копіювання коду; `npm ci` замість `npm install`.
> - Дані бази — у named volume, а не всередині контейнера.
