/** 'next/navigation': redirect/notFound кидають спеціальні помилки (як у Next), хуки читають змодельований стан. */
import { nextState } from './state.js';

export class RedirectError extends Error {
  readonly digest: string;
  constructor(readonly url: string, readonly type: 'replace' | 'push' = 'replace', readonly permanent = false) {
    super('NEXT_REDIRECT');
    this.name = 'RedirectError';
    this.digest = `NEXT_REDIRECT;${type};${url};${permanent ? 308 : 307}`;
  }
}

export class NotFoundError extends Error {
  readonly digest = 'NEXT_HTTP_ERROR_FALLBACK;404';
  constructor() {
    super('NEXT_NOT_FOUND');
    this.name = 'NotFoundError';
  }
}

export function redirect(url: string, type: 'replace' | 'push' = 'replace'): never {
  throw new RedirectError(url, type);
}

export function permanentRedirect(url: string): never {
  throw new RedirectError(url, 'replace', true);
}

export function notFound(): never {
  throw new NotFoundError();
}

export function isRedirectError(e: unknown): e is RedirectError {
  return e instanceof RedirectError;
}

export function isNotFoundError(e: unknown): e is NotFoundError {
  return e instanceof NotFoundError;
}

export function useRouter() {
  return {
    push: (href: string) => void nextState.pushed.push(href),
    replace: (href: string) => void nextState.pushed.push(href),
    back: () => void nextState.pushed.push('<back>'),
    forward: () => void nextState.pushed.push('<forward>'),
    refresh: () => void nextState.pushed.push('<refresh>'),
    prefetch: () => {},
  };
}

export function usePathname(): string {
  return nextState.pathname;
}

export function useSearchParams(): URLSearchParams {
  return nextState.searchParams;
}

export function useParams<T = Record<string, string | string[]>>(): T {
  return nextState.params as T;
}
