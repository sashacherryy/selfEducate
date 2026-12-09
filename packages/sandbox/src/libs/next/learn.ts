/**
 * 'learn:next' — інструменти для перевірки Next.js-завдань:
 *  - renderServer: рендерить (у т.ч. async) серверні компоненти в HTML, як це робить Next на сервері;
 *  - setNavigation/navigation: керування змодельованим роутером;
 *  - cacheCalls: які шляхи/теги ревалідувались.
 */
import type { ReactNode } from 'react';
import { renderToReadableStream } from 'react-dom/server.browser';
import { nextState } from './state.js';

export async function renderServer(node: ReactNode): Promise<string> {
  let caught: unknown;
  const stream = await renderToReadableStream(node, {
    onError(error) {
      caught ??= error;
    },
  });
  await stream.allReady;
  const html = await new Response(stream).text();
  if (caught) throw caught;
  return html;
}

/** Текст без HTML-тегів (зручно для перевірок). */
export function textOf(html: string): string {
  return html.replace(/<!--.*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, ' ').trim();
}

export function setNavigation(next: { pathname?: string; search?: string; params?: Record<string, string | string[]> }): void {
  if (next.pathname !== undefined) nextState.pathname = next.pathname;
  if (next.search !== undefined) nextState.searchParams = new URLSearchParams(next.search);
  if (next.params !== undefined) nextState.params = next.params;
}

export function setCookies(values: Record<string, string>): void {
  nextState.cookies = new Map(Object.entries(values));
}

export function setHeaders(values: Record<string, string>): void {
  nextState.headers = new Map(Object.entries(values).map(([k, v]) => [k.toLowerCase(), v]));
}

export const navigation = {
  get pushed() {
    return [...nextState.pushed];
  },
};

export const cacheCalls = {
  get paths() {
    return [...nextState.revalidatedPaths];
  },
  get tags() {
    return [...nextState.revalidatedTags];
  },
};

export { NotFoundError, RedirectError } from './navigation.js';
