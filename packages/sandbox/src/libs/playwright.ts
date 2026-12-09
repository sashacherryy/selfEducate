/**
 * Сумісна за API міні-реалізація '@playwright/test' для навчальних E2E-завдань.
 * Справжній Playwright керує окремим браузером, а в пісочниці «сторінка» — це навчальний застосунок,
 * змонтований у контейнер поточного документа. Збережено головні ідеї Playwright:
 * локатори за роллю, підписом і текстом, автоочікування дій і перевірок, строгий режим
 * (локатор для дії має знайти рівно один елемент) і підміну мережі через page.route().
 *
 * Тест завдання створює сторінку через createPage(app) з 'learn:playwright' і передає її в код студента.
 */
import { queryAllByLabelText, queryAllByPlaceholderText, queryAllByRole, queryAllByTestId, queryAllByText } from '@testing-library/dom';
import { expect as baseExpect } from '../core/expect.js';

/** Таймаут дій і перевірок. У справжньому Playwright 5 с; у пісочниці коротший, щоб мутанти падали швидко. */
export const DEFAULT_TIMEOUT = 1000;
const BASE_URL = 'http://localhost:3000';

export class TimeoutError extends Error {
  override name = 'TimeoutError';
}

// ---------- застосунок і сторінка ----------

export interface AppContext {
  root: HTMLElement;
  url: URL;
  /** Перехід усередині застосунку (як router.push): змінює URL і перемонтовує застосунок. */
  navigate(path: string): void;
  /** fetch сторінки: спершу обробники page.route(), потім «сервер» застосунку. */
  fetch: typeof fetch;
}
export type App = (ctx: AppContext) => void | (() => void);
export type Server = (request: Request) => Response | Promise<Response>;

type RouteHandler = (route: Route, request: Request) => unknown;

export class Route {
  private settled: Response | 'abort' | 'fallback' | null = null;
  constructor(private readonly req: Request) {}
  request() {
    return this.req;
  }
  async fulfill(opts: { status?: number; json?: unknown; body?: string; contentType?: string; headers?: Record<string, string> } = {}) {
    const headers = new Headers(opts.headers);
    let body = opts.body ?? '';
    if (opts.json !== undefined) {
      body = JSON.stringify(opts.json);
      headers.set('content-type', 'application/json');
    } else if (opts.contentType) headers.set('content-type', opts.contentType);
    this.settled = new Response(body, { status: opts.status ?? 200, headers });
  }
  async abort() {
    this.settled = 'abort';
  }
  async continue() {
    this.settled = 'fallback';
  }
  async fallback() {
    this.settled = 'fallback';
  }
  /** @internal */
  result() {
    return this.settled;
  }
}

function globToRegExp(glob: string): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === '*') {
      if (glob[i + 1] === '*') {
        re += '.*';
        i++;
      } else re += '[^/]*';
    } else if (c === '?') re += '\\?';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

function urlMatches(pattern: string | RegExp | ((url: URL) => boolean), url: string): boolean {
  if (typeof pattern === 'function') return pattern(new URL(url));
  if (pattern instanceof RegExp) return pattern.test(url);
  if (!pattern.includes('*')) return url === new URL(pattern, BASE_URL).href;
  return globToRegExp(pattern.startsWith('/') ? BASE_URL + pattern : pattern).test(url);
}

const openPages = new Set<Page>();

export class Page {
  private currentUrl = new URL('about:blank');
  private unmount: (() => void) | null = null;
  private readonly routes: { pattern: string | RegExp | ((url: URL) => boolean); handler: RouteHandler; times?: number }[] = [];
  readonly root: HTMLElement;
  /** Усі запити, що йшли через fetch сторінки: зручно для перевірок у тестах завдання. */
  readonly requests: Request[] = [];

  constructor(
    private readonly app: App,
    private readonly server: Server = () => new Response('Not found', { status: 404 }),
  ) {
    this.root = document.createElement('div');
    this.root.setAttribute('data-pw-page', '');
    (document.getElementById('root') ?? document.body).appendChild(this.root);
    openPages.add(this);
  }

  url(): string {
    return this.currentUrl.href;
  }

  async goto(url: string): Promise<null> {
    this.mount(new URL(url, BASE_URL));
    await tick();
    return null;
  }

  async reload(): Promise<null> {
    this.mount(new URL(this.currentUrl.href));
    await tick();
    return null;
  }

  private mount(url: URL) {
    this.unmount?.();
    this.unmount = null;
    this.root.innerHTML = '';
    this.currentUrl = url;
    const ctx: AppContext = {
      root: this.root,
      url: new URL(url.href),
      navigate: (path) => queueMicrotask(() => this.mount(new URL(path, this.currentUrl))),
      fetch: (input, init) => this.fetch(input, init),
    };
    const cleanup = this.app(ctx);
    if (typeof cleanup === 'function') this.unmount = cleanup;
  }

  async route(pattern: string | RegExp | ((url: URL) => boolean), handler: RouteHandler, options: { times?: number } = {}) {
    this.routes.unshift({ pattern, handler, times: options.times });
  }

  async unroute(pattern: string | RegExp | ((url: URL) => boolean)) {
    for (let i = this.routes.length - 1; i >= 0; i--) if (String(this.routes[i]!.pattern) === String(pattern)) this.routes.splice(i, 1);
  }

  private async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const request = new Request(new URL(input instanceof Request ? input.url : String(input), this.currentUrl.origin === 'null' ? BASE_URL : this.currentUrl), init ?? (input instanceof Request ? input : undefined));
    this.requests.push(request.clone());
    if (init?.signal?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
    for (const r of [...this.routes]) {
      if (!urlMatches(r.pattern, request.url)) continue;
      if (r.times !== undefined) {
        if (r.times <= 0) continue;
        r.times--;
      }
      const route = new Route(request.clone());
      await r.handler(route, request.clone());
      const result = route.result();
      if (result === 'abort') throw new TypeError('Failed to fetch');
      if (result instanceof Response) return result;
      if (result === null) throw new Error(`Обробник page.route для ${request.url} не викликав route.fulfill(), route.abort() чи route.continue()`);
    }
    const response = Promise.resolve(this.server(request));
    const signal = init?.signal;
    if (!signal) return response;
    return new Promise<Response>((resolve, reject) => {
      const onAbort = () => reject(new DOMException('The operation was aborted.', 'AbortError'));
      signal.addEventListener('abort', onAbort, { once: true });
      response.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
    });
  }

  async waitForURL(url: string | RegExp, options: { timeout?: number } = {}) {
    await retry(() => (matchUrl(this.url(), url) ? true : undefined), options.timeout, () => `page.waitForURL: адреса ${this.url()} не стала ${String(url)}`);
  }

  async waitForTimeout(ms: number) {
    await new Promise((r) => setTimeout(r, ms));
  }

  async close() {
    this.unmount?.();
    this.root.remove();
    openPages.delete(this);
  }

  // ----- локатори -----
  locator(selector: string) {
    return new Locator(this, () => [this.root], '').locator(selector);
  }
  getByRole(role: string, options?: RoleOptions) {
    return new Locator(this, () => [this.root], '').getByRole(role, options);
  }
  getByLabel(text: string | RegExp, options?: TextOptions) {
    return new Locator(this, () => [this.root], '').getByLabel(text, options);
  }
  getByText(text: string | RegExp, options?: TextOptions) {
    return new Locator(this, () => [this.root], '').getByText(text, options);
  }
  getByPlaceholder(text: string | RegExp, options?: TextOptions) {
    return new Locator(this, () => [this.root], '').getByPlaceholder(text, options);
  }
  getByTestId(id: string) {
    return new Locator(this, () => [this.root], '').getByTestId(id);
  }

  keyboard = {
    press: async (key: string) => {
      const el = document.activeElement instanceof HTMLElement ? document.activeElement : this.root;
      await pressKey(el, key);
    },
  };
}

export function createPage(app: App, options: { server?: Server } = {}): Page {
  return new Page(app, options.server);
}

export async function closePages(): Promise<void> {
  for (const p of [...openPages]) await p.close();
}

// ---------- локатори ----------

interface TextOptions {
  exact?: boolean;
}
interface RoleOptions extends TextOptions {
  name?: string | RegExp;
  checked?: boolean;
  disabled?: boolean;
  expanded?: boolean;
  pressed?: boolean;
  selected?: boolean;
  level?: number;
  includeHidden?: boolean;
}

const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();

function textMatcher(text: string | RegExp, exact = false) {
  return (content: string) => {
    const c = normalize(content);
    if (text instanceof RegExp) return text.test(c);
    return exact ? c === normalize(text) : c.toLowerCase().includes(normalize(text).toLowerCase());
  };
}

const show = (v: unknown) => (v instanceof RegExp ? String(v) : JSON.stringify(v));

function describeOptions(o?: object) {
  if (!o) return '';
  const parts = Object.entries(o)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}: ${show(v)}`);
  return parts.length ? `, { ${parts.join(', ')} }` : '';
}

function unique(els: Element[]) {
  return [...new Set(els)];
}

export class Locator {
  constructor(
    readonly page: Page,
    private readonly resolve: () => Element[],
    readonly description: string,
  ) {}

  /** Усі елементи, які зараз знаходить локатор. */
  all(): Element[] {
    return this.resolve();
  }

  private chain(step: string, find: (el: Element) => Element[]) {
    const desc = this.description ? `${this.description}.${step}` : step;
    return new Locator(this.page, () => unique(this.resolve().flatMap(find)), desc);
  }

  locator(selector: string) {
    return this.chain(`locator(${show(selector)})`, (el) => [...el.querySelectorAll(selector)]);
  }
  getByRole(role: string, options: RoleOptions = {}) {
    const { name, exact, includeHidden, ...rest } = options;
    return this.chain(`getByRole(${show(role)}${describeOptions(options)})`, (el) =>
      queryAllByRole(el as HTMLElement, role as never, {
        hidden: includeHidden ?? false,
        ...(name === undefined ? {} : { name: (accessibleName: string) => textMatcher(name, exact)(accessibleName) }),
        ...rest,
      }),
    );
  }
  getByLabel(text: string | RegExp, options: TextOptions = {}) {
    return this.chain(`getByLabel(${show(text)}${describeOptions(options)})`, (el) => queryAllByLabelText(el as HTMLElement, (c) => textMatcher(text, options.exact)(c)));
  }
  getByText(text: string | RegExp, options: TextOptions = {}) {
    return this.chain(`getByText(${show(text)}${describeOptions(options)})`, (el) =>
      queryAllByText(el as HTMLElement, (_c, node) => {
        if (!node) return false;
        const own = textMatcher(text, options.exact)(node.textContent ?? '');
        // Найглибший елемент із таким текстом, як у Playwright: дочірні елементи без збігу не рахуються.
        return own && ![...node.children].some((child) => textMatcher(text, options.exact)(child.textContent ?? ''));
      }, { ignore: 'script, style' }),
    );
  }
  getByPlaceholder(text: string | RegExp, options: TextOptions = {}) {
    return this.chain(`getByPlaceholder(${show(text)})`, (el) => queryAllByPlaceholderText(el as HTMLElement, (c) => textMatcher(text, options.exact)(c)));
  }
  getByTestId(id: string) {
    return this.chain(`getByTestId(${show(id)})`, (el) => queryAllByTestId(el as HTMLElement, id));
  }

  nth(index: number) {
    return new Locator(this.page, () => {
      const all = this.resolve();
      const el = index < 0 ? all[all.length + index] : all[index];
      return el ? [el] : [];
    }, `${this.description}.nth(${index})`);
  }
  first() {
    return this.nth(0);
  }
  last() {
    return this.nth(-1);
  }
  filter(options: { hasText?: string | RegExp; hasNotText?: string | RegExp; has?: Locator; hasNot?: Locator }) {
    const has = (el: Element, loc: Locator) => {
      const inner = new Locator(this.page, () => [el], '');
      // Перевизначаємо корінь вкладеного локатора: шукаємо його кроки всередині el.
      return loc.rebase(inner).all().length > 0;
    };
    return new Locator(this.page, () =>
      this.resolve().filter((el) => {
        const text = el.textContent ?? '';
        if (options.hasText !== undefined && !textMatcher(options.hasText)(text)) return false;
        if (options.hasNotText !== undefined && textMatcher(options.hasNotText)(text)) return false;
        if (options.has && !has(el, options.has)) return false;
        if (options.hasNot && has(el, options.hasNot)) return false;
        return true;
      }), `${this.description}.filter(${describeOptions(options)})`);
  }

  /** @internal Відтворює кроки локатора від іншого кореня (для filter({ has })). */
  rebase(root: Locator): Locator {
    const steps = this.steps ?? [];
    return steps.reduce<Locator>((loc, step) => step(loc), root);
  }
  /** @internal */
  steps?: ((l: Locator) => Locator)[];

  // ----- стан -----
  async count() {
    return this.resolve().length;
  }
  async isVisible() {
    const els = this.resolve();
    return els.length === 1 && isVisible(els[0]!);
  }
  async isHidden() {
    return !(await this.isVisible());
  }
  async isEnabled() {
    return !isDisabled(await this.one('isEnabled'));
  }
  async isDisabled() {
    return isDisabled(await this.one('isDisabled'));
  }
  async isChecked() {
    return Boolean((await this.one('isChecked') as HTMLInputElement).checked);
  }
  async textContent() {
    return (await this.one('textContent')).textContent;
  }
  async innerText() {
    return normalize((await this.one('innerText')).textContent ?? '');
  }
  async allTextContents() {
    return this.resolve().map((el) => el.textContent ?? '');
  }
  async allInnerTexts() {
    return this.resolve().map((el) => normalize(el.textContent ?? ''));
  }
  async inputValue() {
    return (await this.one('inputValue') as HTMLInputElement).value;
  }
  async getAttribute(name: string) {
    return (await this.one('getAttribute')).getAttribute(name);
  }
  async waitFor(options: { state?: 'attached' | 'detached' | 'visible' | 'hidden'; timeout?: number } = {}) {
    const state = options.state ?? 'visible';
    await retry(() => {
      const els = this.resolve();
      const ok =
        state === 'attached' ? els.length > 0 : state === 'detached' ? els.length === 0 : state === 'visible' ? els.some(isVisible) : !els.some(isVisible);
      return ok ? true : undefined;
    }, options.timeout, () => `locator.waitFor: ${this.description} не досяг стану "${state}"`);
  }

  // ----- дії (з автоочікуванням) -----
  private async one(action: string, timeout?: number, actionable = false): Promise<HTMLElement> {
    return retry(() => {
      const els = this.resolve();
      if (els.length > 1) {
        throw new Error(
          `locator.${action}: strict mode violation — ${this.description} знаходить ${els.length} елементи(ів). ` +
            'Уточніть локатор (name, exact, filter) або візьміть first()/nth().',
        );
      }
      const el = els[0] as HTMLElement | undefined;
      if (!el) return undefined;
      if (actionable && (!isVisible(el) || isDisabled(el))) return undefined;
      return el;
    }, timeout, () => `locator.${action}: минув таймаут — чекали на ${this.description}${actionable ? ' (видимий і активний)' : ''}`);
  }

  async click(options: { timeout?: number } = {}) {
    const el = await this.one('click', options.timeout, true);
    for (const type of ['pointerdown', 'mousedown']) el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
    el.focus();
    for (const type of ['pointerup', 'mouseup']) el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
    el.click();
    await tick();
  }
  async dblclick(options: { timeout?: number } = {}) {
    await this.click(options);
    const el = await this.one('dblclick', options.timeout, true);
    el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    await tick();
  }
  async fill(value: string, options: { timeout?: number } = {}) {
    const el = await this.one('fill', options.timeout, true);
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && !el.isContentEditable) {
      throw new Error(`locator.fill: елемент ${this.description} не є полем вводу (<${el.tagName.toLowerCase()}>)`);
    }
    el.focus();
    setValue(el, value);
    await tick();
  }
  async clear(options: { timeout?: number } = {}) {
    await this.fill('', options);
  }
  async pressSequentially(text: string, options: { timeout?: number } = {}) {
    const el = (await this.one('pressSequentially', options.timeout, true)) as HTMLInputElement;
    el.focus();
    for (const ch of text) {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true }));
      setValue(el, el.value + ch);
      el.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true }));
    }
    await tick();
  }
  async press(key: string, options: { timeout?: number } = {}) {
    const el = await this.one('press', options.timeout, true);
    el.focus();
    await pressKey(el, key);
  }
  async check(options: { timeout?: number } = {}) {
    const el = (await this.one('check', options.timeout, true)) as HTMLInputElement;
    if (!el.checked) await this.click(options);
  }
  async uncheck(options: { timeout?: number } = {}) {
    const el = (await this.one('uncheck', options.timeout, true)) as HTMLInputElement;
    if (el.checked) await this.click(options);
  }
  async setChecked(checked: boolean, options: { timeout?: number } = {}) {
    await (checked ? this.check(options) : this.uncheck(options));
  }
  async selectOption(value: string | { label?: string; value?: string }, options: { timeout?: number } = {}) {
    const el = (await this.one('selectOption', options.timeout, true)) as HTMLSelectElement;
    const opt = [...el.options].find((o) =>
      typeof value === 'string' ? o.value === value || normalize(o.textContent ?? '') === value : (value.value === undefined || o.value === value.value) && (value.label === undefined || normalize(o.textContent ?? '') === value.label),
    );
    if (!opt) throw new Error(`locator.selectOption: у ${this.description} немає варіанта ${show(value)}`);
    el.value = opt.value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
    return [opt.value];
  }
  async focus(options: { timeout?: number } = {}) {
    (await this.one('focus', options.timeout)).focus();
  }
  async blur(options: { timeout?: number } = {}) {
    (await this.one('blur', options.timeout)).blur();
  }
}

// Кроки локатора для filter({ has }): записуємо, як локатор будувався від сторінки.
for (const method of ['locator', 'getByRole', 'getByLabel', 'getByText', 'getByPlaceholder', 'getByTestId', 'nth', 'first', 'last', 'filter'] as const) {
  const original = Locator.prototype[method] as (...args: unknown[]) => Locator;
  (Locator.prototype as unknown as Record<string, unknown>)[method] = function (this: Locator, ...args: unknown[]) {
    const next = original.apply(this, args);
    next.steps = [...(this.steps ?? []), (l: Locator) => (l[method] as (...a: unknown[]) => Locator)(...args)];
    return next;
  };
}

function setValue(el: HTMLElement, value: string) {
  if (el.isContentEditable) el.textContent = value;
  else {
    // Нативний сеттер: так зміну бачать і React-компоненти.
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

async function pressKey(el: HTMLElement, key: string) {
  const down = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  const proceed = el.dispatchEvent(down);
  if (proceed && key === 'Enter') {
    if (el instanceof HTMLInputElement && el.form) el.form.requestSubmit();
    else if (el instanceof HTMLButtonElement || el instanceof HTMLAnchorElement) el.click();
  }
  if (proceed && key === ' ' && (el instanceof HTMLButtonElement || (el instanceof HTMLInputElement && el.type === 'checkbox'))) el.click();
  el.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
  await tick();
}

function isVisible(el: Element): boolean {
  if (!el.isConnected || el.getClientRects().length === 0) return false;
  const style = getComputedStyle(el);
  return style.visibility !== 'hidden';
}

function isDisabled(el: Element): boolean {
  return el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true';
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

/** Повторює check, доки він не поверне значення (не undefined), або кидає TimeoutError. Помилки з check пробрасуються одразу. */
async function retry<T>(check: () => T | undefined, timeout = DEFAULT_TIMEOUT, message: () => string): Promise<T> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const v = check();
    if (v !== undefined) return v;
    if (Date.now() >= deadline) throw new TimeoutError(`${message()} (${timeout} мс)`);
    await new Promise((r) => setTimeout(r, 16));
  }
}

function matchUrl(actual: string, expected: string | RegExp) {
  return expected instanceof RegExp ? expected.test(actual) : actual === new URL(expected, BASE_URL).href;
}

// ---------- expect ----------

type Options = { timeout?: number };

function textsOf(loc: Locator) {
  return loc.all().map((el) => normalize(el.textContent ?? ''));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function locatorAssertions(loc: Locator, negate: boolean, message?: string): any {
  const prefix = message ? `${message}: ` : '';
  const poll = async (name: string, check: () => boolean, explain: () => string, options: Options = {}) => {
    const timeout = options.timeout ?? DEFAULT_TIMEOUT;
    const deadline = Date.now() + timeout;
    for (;;) {
      if (check() !== negate) return;
      if (Date.now() >= deadline) {
        throw new Error(`${prefix}expect(${loc.description})${negate ? '.not' : ''}.${name} не виконалось за ${timeout} мс: ${explain()}`);
      }
      await new Promise((r) => setTimeout(r, 16));
    }
  };
  const single = (fnc: (el: HTMLElement) => boolean) => () => {
    const els = loc.all();
    return els.length === 1 && fnc(els[0] as HTMLElement);
  };
  const found = () => {
    const n = loc.all().length;
    return n === 0 ? 'елемент не знайдено' : n > 1 ? `знайдено ${n} елементи(ів), а очікувався один` : '';
  };
  const textCheck = (expected: string | RegExp | (string | RegExp)[], contain: boolean) => () => {
    const texts = textsOf(loc);
    const one = (t: string, e: string | RegExp) => (e instanceof RegExp ? e.test(t) : contain ? t.includes(normalize(e)) : t === normalize(e));
    if (Array.isArray(expected)) return texts.length === expected.length && expected.every((e, i) => one(texts[i]!, e));
    return texts.length === 1 && one(texts[0]!, expected);
  };
  const a = {
    toBeVisible: (o?: Options) => poll('toBeVisible()', single((el) => isVisible(el)), () => found() || 'елемент невидимий', o),
    toBeHidden: (o?: Options) => poll('toBeHidden()', () => !loc.all().some(isVisible), () => 'елемент видимий', o),
    toBeAttached: (o?: Options) => poll('toBeAttached()', () => loc.all().length > 0, () => 'елемента немає в документі', o),
    toBeEnabled: (o?: Options) => poll('toBeEnabled()', single((el) => !isDisabled(el)), () => found() || 'елемент неактивний (disabled)', o),
    toBeDisabled: (o?: Options) => poll('toBeDisabled()', single(isDisabled), () => found() || 'елемент активний', o),
    toBeChecked: (o?: Options) => poll('toBeChecked()', single((el) => Boolean((el as HTMLInputElement).checked)), () => found() || 'не відмічено', o),
    toBeFocused: (o?: Options) => poll('toBeFocused()', single((el) => document.activeElement === el), () => found() || 'фокус на іншому елементі', o),
    toBeEmpty: (o?: Options) => poll('toBeEmpty()', single((el) => (el instanceof HTMLInputElement ? el.value === '' : normalize(el.textContent ?? '') === '')), () => found() || 'елемент не порожній', o),
    toHaveText: (expected: string | RegExp | (string | RegExp)[], o?: Options) =>
      poll(`toHaveText(${show(expected)})`, textCheck(expected, false), () => `текст: ${show(textsOf(loc))}`, o),
    toContainText: (expected: string | RegExp | (string | RegExp)[], o?: Options) =>
      poll(`toContainText(${show(expected)})`, textCheck(expected, true), () => `текст: ${show(textsOf(loc))}`, o),
    toHaveValue: (expected: string | RegExp, o?: Options) =>
      poll(`toHaveValue(${show(expected)})`, single((el) => {
        const v = (el as HTMLInputElement).value;
        return expected instanceof RegExp ? expected.test(v) : v === expected;
      }), () => found() || `значення: ${show((loc.all()[0] as HTMLInputElement | undefined)?.value)}`, o),
    toHaveCount: (n: number, o?: Options) => poll(`toHaveCount(${n})`, () => loc.all().length === n, () => `знайдено ${loc.all().length}`, o),
    toHaveAttribute: (name: string, value?: string | RegExp, o?: Options) =>
      poll(`toHaveAttribute(${show(name)}${value === undefined ? '' : `, ${show(value)}`})`, single((el) => {
        const v = el.getAttribute(name);
        if (v === null) return false;
        return value === undefined || (value instanceof RegExp ? value.test(v) : v === value);
      }), () => found() || `атрибут ${name}=${show(loc.all()[0]?.getAttribute(name))}`, o),
    toHaveClass: (expected: string | RegExp, o?: Options) =>
      poll(`toHaveClass(${show(expected)})`, single((el) => (expected instanceof RegExp ? expected.test(el.className) : el.className === expected)), () => found() || `class="${loc.all()[0]?.className}"`, o),
  };
  return {
    ...a,
    get not() {
      return locatorAssertions(loc, !negate, message);
    },
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function pageAssertions(page: Page, negate: boolean, message?: string): any {
  const prefix = message ? `${message}: ` : '';
  return {
    toHaveURL: async (expected: string | RegExp, options: Options = {}) => {
      const timeout = options.timeout ?? DEFAULT_TIMEOUT;
      const deadline = Date.now() + timeout;
      for (;;) {
        if (matchUrl(page.url(), expected) !== negate) return;
        if (Date.now() >= deadline) throw new Error(`${prefix}expect(page)${negate ? '.not' : ''}.toHaveURL(${show(expected)}) не виконалось за ${timeout} мс: адреса ${page.url()}`);
        await new Promise((r) => setTimeout(r, 16));
      }
    },
    get not() {
      return pageAssertions(page, !negate, message);
    },
  };
}

export function expect(actual: unknown, message?: string): any {
  if (actual instanceof Locator) return locatorAssertions(actual, false, message);
  if (actual instanceof Page) return pageAssertions(actual, false, message);
  return baseExpect(actual, message);
}
Object.assign(expect, baseExpect);
