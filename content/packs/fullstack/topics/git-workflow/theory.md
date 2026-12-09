# Git: щоденний робочий процес

Git зберігає історію як ланцюжок **комітів** — знімків проєкту. Гілка — це просто рухомий покажчик на коміт.

```mermaid
gitGraph
  commit id: "init"
  commit id: "api"
  branch feature/login
  checkout feature/login
  commit id: "форма"
  commit id: "валідація"
  checkout main
  commit id: "hotfix"
  checkout feature/login
  merge main
  checkout main
  merge feature/login
```

## Три зони

```steps
### Робоча тека
Файли, які ви редагуєте. `git status` показує, що змінено.
---
### Індекс (staging)
`git add <файл>` готує зміни до коміту. `git add -p` дозволяє додати частину змін.
---
### Репозиторій
`git commit -m "повідомлення"` записує знімок з індексу в історію.
---
### Віддалений репозиторій
`git push` надсилає коміти на сервер, `git pull` (= fetch + merge/rebase) забирає чужі.
```

## Щоденний цикл

| Крок | Команда |
|---|---|
| Оновити main | `git switch main && git pull` |
| Нова гілка | `git switch -c feature/login` |
| Подивитися зміни | `git status`, `git diff` |
| Закомітити | `git add . && git commit -m "feat: форма входу"` |
| Надіслати | `git push -u origin feature/login` |
| Підтягнути main у гілку | `git fetch && git rebase origin/main` |

> [!KEY] merge чи rebase
> `merge` зберігає історію як є і додає коміт злиття. `rebase` переписує ваші коміти поверх нової бази — історія лінійна, але **не робіть rebase комітів, які вже хтось забрав**.

> [!WARN] Небезпечні команди
> `git reset --hard` і `git push --force` знищують зміни. Якщо потрібно переписати свою гілку після rebase, використовуйте `git push --force-with-lease`: він не перезапише чужі коміти.

## Повідомлення комітів

Conventional Commits: `feat:`, `fix:`, `refactor:`, `docs:`, `test:`, `chore:`. Перший рядок до ~72 символів, у наказовому способі: «fix: обробити порожню відповідь».

## Як застосувати в проєкті

> [!PROJECT] Чекліст
> - Одна гілка — одна задача; невеликі PR легше переглядати.
> - Перед PR: `git fetch && git rebase origin/main`, прогнати тести.
> - Захистіть main: зміни лише через PR з проходженням CI.
> - Додайте `.gitignore` для `node_modules`, `.env`, артефактів збірки.
