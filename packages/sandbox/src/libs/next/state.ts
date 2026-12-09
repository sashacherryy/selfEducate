/** Спільний стан Next-шимів: навігація, cookies/headers, виклики кешу. Скидається перед кожним запуском. */
export const nextState = {
  pathname: '/',
  searchParams: new URLSearchParams(),
  params: {} as Record<string, string | string[]>,
  pushed: [] as string[],
  cookies: new Map<string, string>(),
  headers: new Map<string, string>(),
  revalidatedPaths: [] as string[],
  revalidatedTags: [] as string[],
};

export function resetNextState(): void {
  nextState.pathname = '/';
  nextState.searchParams = new URLSearchParams();
  nextState.params = {};
  nextState.pushed = [];
  nextState.cookies = new Map();
  nextState.headers = new Map();
  nextState.revalidatedPaths = [];
  nextState.revalidatedTags = [];
}
