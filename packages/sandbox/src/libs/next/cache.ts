/** 'next/cache': revalidatePath/revalidateTag записують виклики, щоб тести могли їх перевірити. */
import { nextState } from './state.js';

export function revalidatePath(path: string, _type?: 'page' | 'layout'): void {
  nextState.revalidatedPaths.push(path);
}

export function revalidateTag(tag: string): void {
  nextState.revalidatedTags.push(tag);
}

export function updateTag(tag: string): void {
  nextState.revalidatedTags.push(tag);
}

/**
 * Спрощений unstable_cache: мемоізує результат за ключем і аргументами. Запис інвалідовується,
 * якщо після його збереження викликали revalidateTag/updateTag з одним із його тегів.
 */
export function unstable_cache<A extends unknown[], R>(fn: (...args: A) => Promise<R>, keyParts: string[] = [], options: { tags?: string[] } = {}) {
  const store = new Map<string, { value: R; seen: number }>();
  return async (...args: A): Promise<R> => {
    const key = JSON.stringify([keyParts, args]);
    const hit = store.get(key);
    const invalidated = hit && nextState.revalidatedTags.slice(hit.seen).some((t) => (options.tags ?? []).includes(t));
    if (hit && !invalidated) return hit.value;
    const value = await fn(...args);
    store.set(key, { value, seen: nextState.revalidatedTags.length });
    return value;
  };
}
