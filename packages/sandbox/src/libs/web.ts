/**
 * Сторінка для завдань з HTML, CSS і браузерного JavaScript (мови html, css, dom).
 * Працює лише в iframe пісочниці: розмітка монтується в справжній документ, тож тести бачать
 * DOM, доступні ролі й назви (Testing Library) та обчислені стилі (getComputedStyle).
 *
 * Тести отримують сторінку через `import page from './solution'` (html, css):
 *  - page.root — контейнер, у якому змонтовано сторінку;
 *  - page.document — документ, розібраний із вашого HTML як окремий файл (для <head>, <title>, lang);
 *  - page.sheet — таблиця стилів рішення (CSSOM): правила, селектори, @media;
 *  - await page.at(ширина) — змінює ширину вікна пісочниці (справжні media queries) і повертає { window, document }.
 */
import type { Language } from '../protocol.js';
import { DEFAULT_VIEWPORT } from '../protocol.js';

export interface Viewport {
  window: Window;
  document: Document;
}

export interface Page {
  __esModule: true;
  default: Page;
  /** Текст рішення (HTML або CSS). */
  source: string;
  html: string;
  css: string;
  /** Документ, розібраний із HTML як окремий файл: <html lang>, <head>, <title>, <meta>. */
  document: Document;
  /** Контейнер у живому документі, куди змонтовано сторінку. */
  root: HTMLElement;
  /** Розібрані стилі рішення (для css) або перший <style> сторінки (для html). */
  sheet: CSSStyleSheet | null;
  /** Усі CSS-правила стилів рішення, включно з правилами всередині @media і @container. */
  rules(): CSSStyleRule[];
  /** Змінює розмір вікна пісочниці (px) і повертає його window і document: для media queries. Після запуску розмір повертається. */
  at(width: number, height?: number): Promise<Viewport>;
}

/**
 * Розмір вікна пісочниці. Вкладені iframe у пісочниці мають окреме походження й недоступні з тестів,
 * тому page.at() просить сторінку-хост змінити розмір самого iframe і чекає, поки він застосується.
 */
export async function resizeViewport(width: number, height: number): Promise<void> {
  if (window.innerWidth === width && window.innerHeight === height) return;
  window.parent.postMessage({ type: 'viewport', width, height }, '*');
  const deadline = Date.now() + 3000;
  while (window.innerWidth !== width || window.innerHeight !== height) {
    if (Date.now() > deadline) throw new Error(`Не вдалося змінити ширину вікна пісочниці до ${width}px`);
    await new Promise((r) => setTimeout(r, 16));
  }
}

/** Повертає вікну пісочниці розмір за замовчуванням (800×600). */
export async function cleanupViewports(): Promise<void> {
  await resizeViewport(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height).catch(() => {});
}

/** Базові стилі iframe (шрифт, кнопки) вимикаються: HTML/CSS-завдання бачать «чистий» документ. */
export function setBaseStyles(enabled: boolean): void {
  const base = document.getElementById('sandbox-base') as HTMLStyleElement | null;
  if (base?.sheet) base.sheet.disabled = !enabled;
}

function fullDocument(language: Language, solution: string, setup: string): string {
  if (language === 'html') return solution;
  if (language === 'css') return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><style>${solution}</style></head><body>${setup}</body></html>`;
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"></head><body>${setup}</body></html>`;
}

/** Вміст для живого документа: стилі з <head> і тіло сторінки. */
function bodyMarkup(language: Language, solution: string, setup: string, parsed: Document): string {
  if (language === 'css') return `<style data-learn="solution">${solution}</style>${setup}`;
  if (language === 'dom') return setup;
  const styles = [...parsed.head.querySelectorAll('style')].map((s) => s.outerHTML).join('');
  return styles + parsed.body.innerHTML;
}

export function mountPage(job: { language: Language; solution: string; setup?: string }, root: HTMLElement): Page {
  setBaseStyles(false);
  const setup = job.setup ?? '';
  const html = fullDocument(job.language, job.solution, setup);
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  root.innerHTML = bodyMarkup(job.language, job.solution, setup, parsed);

  const at = async (width: number, height: number = DEFAULT_VIEWPORT.height): Promise<Viewport> => {
    await resizeViewport(width, height);
    return { window, document };
  };

  const sheet = (root.querySelector('style') as HTMLStyleElement | null)?.sheet ?? null;
  const flatten = (list: CSSRuleList): CSSStyleRule[] =>
    [...list].flatMap((r) => (r instanceof CSSStyleRule ? [r] : 'cssRules' in r ? flatten((r as CSSGroupingRule).cssRules) : []));

  const page = {
    __esModule: true as const,
    sheet,
    rules: () => (sheet ? flatten(sheet.cssRules) : []),
    source: job.solution,
    html: job.language === 'css' ? setup : job.language === 'html' ? job.solution : setup,
    css: job.language === 'css' ? job.solution : '',
    document: parsed,
    root,
    at,
  } as Page;
  page.default = page;
  return page;
}

/** Сховище в памʼяті: у пісочниці (окреме походження) справжні localStorage/sessionStorage недоступні. */
class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string) {
    return this.map.has(String(key)) ? this.map.get(String(key))! : null;
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(String(key));
  }
  setItem(key: string, value: string) {
    this.map.set(String(key), String(value));
  }
  [name: string]: unknown;
}

/** Ставить сховища в памʼяті, якщо справжні недоступні, і очищує їх перед кожним запуском. */
export function resetStorages(): void {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    let storage: Storage | null = null;
    try {
      storage = window[name];
    } catch {
      storage = null;
    }
    if (!storage) {
      storage = new MemoryStorage();
      Object.defineProperty(window, name, { value: storage, configurable: true, writable: true });
    }
    storage.clear();
  }
}

// ---------- фокус ----------

/**
 * Chrome ігнорує element.focus() в iframe з іншим походженням, поки той не отримав фокус від користувача.
 * Тести пісочниці (фокус після помилки форми, пастка фокусу в діалозі) мають працювати без кліку, тож
 * фокус емулюється: focus() запамʼятовує елемент, document.activeElement повертає його, а події
 * focus/blur/focusin/focusout надсилаються як у браузері. Коли справжній фокус доступний, працює він.
 */
let virtualFocus: HTMLElement | null = null;
let focusShimInstalled = false;

function isFocusable(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled || el.closest('[inert]')) return false;
  if (el.tabIndex < 0 && !el.hasAttribute('tabindex')) return false;
  return el.getClientRects().length > 0 || el === document.body;
}

export function installFocusShim(): void {
  if (focusShimInstalled) return;
  focusShimInstalled = true;
  const active = Object.getOwnPropertyDescriptor(Document.prototype, 'activeElement')!;
  const realActive = () => active.get!.call(document) as Element | null;
  const realFocus = HTMLElement.prototype.focus;
  const realBlur = HTMLElement.prototype.blur;
  const fire = (el: Element, type: 'focus' | 'blur' | 'focusin' | 'focusout', related: Element | null) =>
    el.dispatchEvent(new FocusEvent(type, { bubbles: type === 'focusin' || type === 'focusout', relatedTarget: related }));

  Object.defineProperty(Document.prototype, 'activeElement', {
    configurable: true,
    get(this: Document) {
      const real = active.get!.call(this) as Element | null;
      if (this === document && virtualFocus?.isConnected && (real === null || real === this.body)) return virtualFocus;
      return real;
    },
  });

  HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions) {
    realFocus.call(this, options);
    if (realActive() === this) {
      virtualFocus = null;
      return;
    }
    if (this.ownerDocument !== document || !isFocusable(this)) return;
    const prev = document.activeElement;
    if (prev === this) return;
    if (prev && prev !== document.body) {
      fire(prev, 'blur', this);
      fire(prev, 'focusout', this);
    }
    virtualFocus = this;
    fire(this, 'focus', prev);
    fire(this, 'focusin', prev);
  };

  HTMLElement.prototype.blur = function (this: HTMLElement) {
    realBlur.call(this);
    if (virtualFocus !== this) return;
    virtualFocus = null;
    fire(this, 'blur', null);
    fire(this, 'focusout', null);
  };
}

/** Скидає емульований фокус перед новим запуском. */
export function resetFocus(): void {
  virtualFocus = null;
}
