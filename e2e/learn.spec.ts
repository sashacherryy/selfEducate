import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { parse } from 'yaml';

test.describe.configure({ mode: 'serial' });

/** Правильні відповіді й еталони беремо прямо з контенту, щоб тест не розходився з ним. */
const topicFile = resolve(import.meta.dirname, '..', 'content', 'packs', 'fullstack', 'topics', 'js-essentials', 'topic.yaml');
const topic = parse(readFileSync(topicFile, 'utf8')) as {
  title: string;
  tasks: { id: string; title: string; options?: string[]; answer?: number[]; items?: string[]; solution?: string; checklist?: string[] }[];
};
const task = (id: string) => topic.tasks.find((t) => t.id === id)!;
const FUNDAMENTALS = 'Основи (TS, HTTP, Git, тести)';

async function next(page: Page, heading?: string) {
  await page.getByRole('button', { name: 'Далі', exact: true }).click();
  if (heading) await expect(page.getByRole('heading', { name: heading })).toBeVisible();
}
const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true });

test('перший запуск: детальне опитування з відновленням чернетки → карта навчання', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole('heading', { name: 'Складімо ваш план навчання' })).toBeVisible();

  await page.getByLabel('Освіжити й наздогнати').check();
  await next(page, 'Які технології входять у ваш стек?');
  await page.getByRole('checkbox', { name: /^JavaScript / }).check();
  await page.getByRole('checkbox', { name: /^React / }).check();
  await next(page, 'Як ви оцінюєте себе в кожній області?');

  // Перезавантаження посеред опитування: відповіді збережені, продовжуємо з того ж кроку.
  await page.reload();
  await expect(page.getByText('Крок 3 з 10. Продовжуємо з місця, де ви зупинились.')).toBeVisible();

  await page.getByLabel(`${FUNDAMENTALS}: Middle`).check();
  await page.getByLabel('Frontend: Не знайомий').check();
  await next(page, 'З якого рівня почати план?');
  await radio(page, 'Intern (стажер)').check();
  await next(page, 'До якого рівня дійти?');
  await radio(page, 'Intern (стажер)').check();
  await next(page, 'У якому темпі?');
  await page.getByLabel('Спринт').check();
  await next(page, 'Скільки годин на тиждень?');
  await page.getByLabel('Годин на тиждень').fill('5');
  await next(page, 'Як вам легше запамʼятовувати?');
  await page.getByLabel('Схеми й діаграми').check();
  await next(page);
  // Для основ (Middle) є перевірочні запитання; їх можна пропустити.
  await expect(page.getByRole('heading', { name: 'Кілька перевірочних запитань' })).toBeVisible();
  await page.getByRole('button', { name: 'Пропустити перевірку' }).click();

  await expect(page.getByRole('heading', { name: 'Перевірте відповіді' })).toBeVisible();
  await expect(page.getByText('Intern (стажер) до Intern (стажер)')).toBeVisible();
  await page.getByRole('button', { name: 'Скласти план' }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('group', { name: 'Карта навчання за областями' })).toBeVisible();
  const route = page.getByRole('list', { name: 'Маршрут по темах' });
  await expect(route.getByRole('listitem')).toHaveCount(2);
  await expect(route.getByRole('listitem').first()).toContainText('швидке повторення');
  await expect(route.getByRole('listitem').nth(1)).toContainText('Заблоковано');
  await expect(page.getByRole('region', { name: 'Наступна станція' })).toContainText(topic.title);
});

test('тема: теорія з діаграмами, шпаргалка, картки → квіз', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('list', { name: 'Маршрут по темах' }).getByRole('link', { name: `1. ${topic.title}` }).click();
  await expect(page.getByRole('heading', { name: topic.title, level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Шпаргалка' })).toBeVisible();
  // Основи в режимі швидкого повторення: теорія згорнута, на виду шпаргалка.
  await page.getByRole('button', { name: 'Розгорнути' }).click();
  await expect(page.locator('.theory')).toContainText('Як застосувати в проєкті');
  // Діаграми рендеряться ліниво, коли наближаються до екрана.
  await page.locator('.theory .diagram').first().scrollIntoViewIfNeeded();
  await expect(page.locator('.theory .diagram svg').first()).toBeVisible();
  await page.getByRole('button', { name: 'Прочитано, до завдань' }).click();
  await expect(page.getByText('прочитано', { exact: true })).toBeVisible();

  const quiz = task('const-let');
  await page.getByRole('link', { name: quiz.title }).click();
  await expect(page.getByRole('heading', { name: quiz.title, level: 1 })).toBeVisible();
  const wrong = quiz.options!.findIndex((_, i) => !quiz.answer!.includes(i));
  await page.getByLabel(quiz.options![wrong]!).check();
  await page.getByRole('button', { name: 'Перевірити', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Не зовсім');
  await page.getByLabel(quiz.options![quiz.answer![0]!]!).check();
  await page.getByRole('button', { name: 'Перевірити', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Правильно!');
  await page.getByRole('link', { name: 'Наступне завдання' }).click();
  await expect(page.getByRole('heading', { name: task('event-loop-order').title, level: 1 })).toBeVisible();
});

test('впорядкування: стрілками вибудувати правильний порядок', async ({ page }) => {
  const order = task('event-loop-order');
  await page.goto('/topics/js-essentials/tasks/event-loop-order');
  const texts = () => page.locator('li[draggable] > span:nth-child(2)').allInnerTexts();
  await expect(page.locator('li[draggable]')).toHaveCount(order.items!.length);
  for (let k = 0; k < order.items!.length; k++) {
    const at = (await texts()).indexOf(order.items![k]!);
    for (let n = at; n > k; n--) {
      await page.getByRole('button', { name: `Вгору: ${order.items![k]}` }).click();
      await expect.poll(async () => (await texts()).indexOf(order.items![k]!)).toBe(n - 1);
    }
  }
  expect(await texts()).toEqual(order.items);
  await page.getByRole('button', { name: 'Перевірити порядок' }).click();
  await expect(page.getByRole('status')).toContainText('Правильний порядок!');
});

test('код у браузері: заготовка падає, автозбереження, еталон проходить', async ({ page }) => {
  const code = task('make-counter');
  await page.goto('/topics/js-essentials/tasks/make-counter');
  await expect(page.getByRole('heading', { name: code.title, level: 1 })).toBeVisible();
  const editor = page.getByTestId('code-editor').locator('.cm-content');
  await expect(editor).toContainText('ваш код');

  await page.getByTestId('run-tests').click();
  await expect(page.getByTestId('attempt-result')).toContainText('Не пройшло тестів', { timeout: 60_000 });

  await editor.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(code.solution!);
  await expect(page.getByText('збережено', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('code-editor').locator('.cm-content')).toContainText('let count = start');

  await page.getByTestId('run-tests').click();
  await expect(page.getByTestId('attempt-result')).toContainText('Усі тести пройдено', { timeout: 60_000 });
  await expect(page.getByTestId('test-report').locator('li.fail')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Еталон' })).toBeVisible();
});

test('практичне завдання з чеклістом', async ({ page }) => {
  const open = task('js-in-project');
  await page.goto('/topics/js-essentials/tasks/js-in-project');
  const items = page.locator('.option input[type=checkbox]');
  await expect(items).toHaveCount(open.checklist!.length);
  await items.nth(0).check();
  await page.getByRole('button', { name: 'Зберегти звіт' }).click();
  await expect(page.getByRole('status')).toContainText('Ще не всі пункти');
  for (let i = 1; i < open.checklist!.length; i++) await items.nth(i).check();
  await page.getByRole('button', { name: 'Зберегти звіт' }).click();
  await expect(page.getByRole('status')).toContainText('Зараховано');
  await page.goto('/topics/js-essentials');
  await expect(page.getByLabel('зараховано')).toHaveCount(4);
});

test('повторення: картки з початої теми, оцінка переносить картку', async ({ page }) => {
  await page.goto('/review');
  await expect(page.getByRole('heading', { name: 'Повторення' })).toBeVisible();
  const card = page.getByRole('region', { name: 'Поточна картка' });
  await expect(card).toContainText('Картка 1 з');
  await page.locator('button.btn', { hasText: 'Показати відповідь' }).click();
  await page.getByRole('group', { name: 'Наскільки легко згадали' }).getByRole('button', { name: /^Згадав/ }).click();
  await expect(card).toContainText('Картка 2 з');
});

test('повторний вхід: без опитування; зміна цілі зберігає прогрес', async ({ page }) => {
  await page.goto('/onboarding');
  await expect(page).toHaveURL(/\/$/);

  await page.goto('/goal');
  await expect(page.getByRole('heading', { name: 'Зміна цілі навчання' })).toBeVisible();
  await expect(page.getByLabel('Освіжити й наздогнати')).toBeChecked();
  await next(page, 'Які технології входять у ваш стек?');
  await page.getByRole('checkbox', { name: /^TypeScript / }).check();
  for (const h of ['Як ви оцінюєте себе в кожній області?', 'З якого рівня почати план?', 'До якого рівня дійти?', 'У якому темпі?', 'Скільки годин на тиждень?', 'Як вам легше запамʼятовувати?']) {
    await next(page, h);
  }
  await next(page, 'Кілька перевірочних запитань');
  await page.getByRole('button', { name: 'Пропустити перевірку' }).click();
  await expect(page.getByRole('heading', { name: 'Перевірте відповіді' })).toBeVisible();
  await page.getByRole('button', { name: 'Застосувати нову ціль' }).click();
  await expect(page.getByRole('heading', { name: 'Ціль оновлено' })).toBeVisible();
  await page.getByRole('link', { name: 'До карти навчання' }).click();
  const route = page.getByRole('list', { name: 'Маршрут по темах' });
  await expect(route.getByRole('listitem')).toHaveCount(3);
  await expect(route.getByRole('listitem').first()).toContainText('4/10');
});

test('«Пройти заново»: новий варіант задач, найкращий результат зберігається', async ({ page }) => {
  await page.goto('/topics/js-essentials');
  const replay = page.getByRole('region', { name: 'Повторне проходження' });
  await expect(replay).toContainText('Найкращий результат');
  page.once('dialog', (d) => void d.accept());
  await replay.getByRole('button', { name: 'Пройти заново' }).click();
  await expect(replay).toContainText('проходження 2');
  await expect(replay).toContainText('4/10');
  await expect(page.getByLabel('зараховано')).toHaveCount(0);

  await page.getByRole('link', { name: 'Лічильник на замиканні' }).click();
  await expect(page.getByText('варіант 2 з 3')).toBeVisible();
  await expect(page.locator('.prompt')).toContainText('createTally');
  await expect(page.getByTestId('code-editor').locator('.cm-content')).toContainText('createTally');

  // Карта показує прогрес нового проходження; найкращий результат лишився на сторінці теми.
  await page.goto('/');
  await expect(page.getByRole('list', { name: 'Маршрут по темах' }).getByRole('listitem').first()).toContainText('0/10');
});
