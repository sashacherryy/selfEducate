/**
 * Модулі, доступні коду в пісочниці через import. Справжні бібліотеки (React, Redux Toolkit,
 * Zustand, Drizzle, PGlite, RxJS, Testing Library) підвантажуються ліниво окремими чанками,
 * тож задача з SQL не тягне React, а задача з React — Postgres.
 *
 * '@nestjs/*', 'next/*', 'supertest' і '@playwright/test' — сумісні за API міні-реалізації (див. ../libs),
 * бо справжні пакети потребують Node.js.
 */
type Loader = () => Promise<unknown>;

const REGISTRY: Record<string, Loader> = {
  react: () => import('react'),
  'react/jsx-runtime': () => import('react/jsx-runtime'),
  'react/jsx-dev-runtime': () => import('react/jsx-runtime'),
  'react-dom': () => import('react-dom'),
  'react-dom/client': () => import('react-dom/client'),
  'react-dom/server': () => import('react-dom/server.browser'),
  '@reduxjs/toolkit': () => import('@reduxjs/toolkit'),
  '@reduxjs/toolkit/query': () => import('@reduxjs/toolkit/query'),
  'react-redux': () => import('react-redux'),
  zustand: () => import('zustand'),
  'zustand/vanilla': () => import('zustand/vanilla'),
  'zustand/middleware': () => import('zustand/middleware'),
  'zustand/shallow': () => import('zustand/shallow'),
  'zustand/react/shallow': () => import('zustand/react/shallow'),
  'drizzle-orm': () => import('drizzle-orm'),
  'drizzle-orm/pg-core': () => import('drizzle-orm/pg-core'),
  'drizzle-orm/pglite': () => import('../libs/drizzle-pglite.js'),
  '@electric-sql/pglite': () => import('../libs/pglite.js'),
  rxjs: () => import('rxjs'),
  'rxjs/operators': () => import('rxjs/operators'),
  zod: () => import('zod'),
  yaml: () => import('yaml'),
  'reflect-metadata': async () => ({}),
  '@testing-library/react': () => import('@testing-library/react'),
  '@testing-library/dom': () => import('@testing-library/dom'),
  '@testing-library/user-event': () => import('@testing-library/user-event'),
  '@nestjs/common': () => import('../libs/nest/common.js'),
  '@nestjs/core': () => import('../libs/nest/core.js'),
  '@nestjs/testing': () => import('../libs/nest/testing.js'),
  supertest: () => import('../libs/nest/supertest.js'),
  '@playwright/test': () => import('../libs/playwright.js'),
  'learn:playwright': () => import('../libs/playwright.js'),
  'next/server': () => import('../libs/next/server.js'),
  'next/navigation': () => import('../libs/next/navigation.js'),
  'next/headers': () => import('../libs/next/headers.js'),
  'next/cache': () => import('../libs/next/cache.js'),
  'next/link': () => import('../libs/next/link.js'),
  'learn:next': () => import('../libs/next/learn.js'),
  'learn:sql': () => import('../libs/sql.js'),
  'learn:docker': () => import('../libs/docker.js'),
  'learn:shell': () => import('../libs/shell.js'),
};

export function isKnownModule(name: string): boolean {
  return name in REGISTRY;
}

export function knownModules(): string[] {
  return Object.keys(REGISTRY);
}

const cache = new Map<string, unknown>();

/** Приводить ESM-простір імен до вигляду, який очікує CommonJS-код після TypeScript (esModuleInterop). */
function interop(ns: unknown): unknown {
  if (ns === null || typeof ns !== 'object') return ns;
  const out: Record<string | symbol, unknown> = {};
  for (const key of Object.keys(ns)) out[key] = (ns as Record<string, unknown>)[key];
  if (!('default' in out)) out.default = ns;
  // CommonJS-пакети (react, react-dom…) у збірці мають лише default: розгортаємо іменовані експорти, як це робить Node.
  const def = out.default;
  if (def && (typeof def === 'object' || typeof def === 'function') && def !== ns) {
    for (const key of Object.keys(def)) if (!(key in out)) out[key] = (def as Record<string, unknown>)[key];
  }
  Object.defineProperty(out, '__esModule', { value: true });
  return out;
}

export async function preload(names: string[]): Promise<void> {
  await Promise.all(
    names.map(async (name) => {
      if (cache.has(name) || !REGISTRY[name]) return;
      cache.set(name, interop(await REGISTRY[name]()));
    }),
  );
}

export function loaded(name: string): unknown {
  return cache.get(name);
}
