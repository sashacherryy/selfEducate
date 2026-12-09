/** Текст рішення для «нетипізованих» мов (Dockerfile, YAML, shell): задається пісочницею перед тестами. */
let current = '';

export function setSource(text: string): void {
  current = text;
}

export function source(): string {
  return current;
}
