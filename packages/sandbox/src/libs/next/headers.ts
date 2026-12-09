/** 'next/headers': cookies() і headers() — асинхронні, як у Next 15+. */
import { nextState } from './state.js';

export async function cookies() {
  return {
    get: (name: string) => (nextState.cookies.has(name) ? { name, value: nextState.cookies.get(name)! } : undefined),
    has: (name: string) => nextState.cookies.has(name),
    getAll: () => [...nextState.cookies].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void nextState.cookies.set(name, value),
    delete: (name: string) => void nextState.cookies.delete(name),
  };
}

export async function headers() {
  return new Headers([...nextState.headers]);
}
