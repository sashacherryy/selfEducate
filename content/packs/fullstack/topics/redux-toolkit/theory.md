# Redux Toolkit: передбачуваний глобальний стан

Redux тримає стан застосунку в одному **store**. Змінити його можна лише відправивши **action**, а новий стан обчислює чиста функція **reducer**. Redux Toolkit (RTK) — офіційний спосіб писати Redux без шаблонного коду.

```mermaid
flowchart LR
  UI[Компонент] -->|"dispatch(action)"| S[Store]
  S --> R["Reducer: (state, action) => newState"]
  R --> S
  S -->|"useSelector(selectX)"| UI
```

## createSlice

```ts
const todosSlice = createSlice({
  name: 'todos',
  initialState: [] as Todo[],
  reducers: {
    added(state, action: PayloadAction<string>) {
      state.push({ id: nanoid(), title: action.payload, done: false }); // «мутація» безпечна завдяки Immer
    },
    toggled(state, action: PayloadAction<string>) {
      const t = state.find((x) => x.id === action.payload);
      if (t) t.done = !t.done;
    },
  },
});
export const { added, toggled } = todosSlice.actions;
```

> [!KEY] Immer
> Усередині `createSlice` можна писати «мутуючий» код: Immer створить новий незмінний стан. Поза редʼюсерами мутувати стан і далі не можна.

## Асинхронність: createAsyncThunk

```steps
### dispatch(fetchTodos())
Thunk стартує і одразу відправляє `todos/fetch/pending`.
---
### Запит
Виконується ваша async-функція (`fetch`, API-клієнт).
---
### Успіх
Відправляється `todos/fetch/fulfilled` з даними як `payload`.
---
### Помилка
Або `todos/fetch/rejected` з `error`. Ці три дії обробляються в `extraReducers`.
```

## Селектори

Селектор — функція `state => дані`. `createSelector` мемоізує похідні дані, щоб компонент не перерендерювався без потреби.

| Що тримати в Redux | Що ні |
|---|---|
| дані, потрібні багатьом частинам UI | стан одного інпуту |
| складні переходи стану | серверний кеш (краще RTK Query / TanStack Query) |
| те, що треба відлагоджувати в DevTools | тимчасові UI-прапорці одного компонента |

> [!TIP] RTK Query
> Для серверних даних (списки з API, кеш, повторні запити) використовуйте RTK Query: він сам керує `isLoading`, кешем і інвалідацією за тегами.

## Як застосувати в проєкті

> [!PROJECT] Чекліст
> - Один слайс — одна предметна область (`cart`, `auth`, `ui`).
> - Компоненти читають стан лише через селектори, а не `state.a.b.c` напряму.
> - Типізуйте `RootState` і `AppDispatch` через `store.getState` і `store.dispatch`.
> - Серверні дані — в RTK Query, а не в ручних thunk зі `status` у кожному слайсі.
