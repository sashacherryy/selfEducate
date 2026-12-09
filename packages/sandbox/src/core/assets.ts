/** Базова адреса файлів пісочниці (/sandbox/), обчислена від URL поточного модуля. */
const BASE = new URL('./', import.meta.url).href;

export function assetUrl(name: string): string {
  return new URL(name, BASE).href;
}
