/** 'next/server': NextResponse і NextRequest поверх стандартних Request/Response (як у Route Handlers). */
class RequestCookies {
  constructor(private readonly header: string | null) {}
  private all(): Map<string, string> {
    const map = new Map<string, string>();
    for (const part of (this.header ?? '').split(';')) {
      const i = part.indexOf('=');
      if (i > 0) map.set(part.slice(0, i).trim(), decodeURIComponent(part.slice(i + 1).trim()));
    }
    return map;
  }
  get(name: string) {
    const value = this.all().get(name);
    return value === undefined ? undefined : { name, value };
  }
  has(name: string) {
    return this.all().has(name);
  }
  getAll() {
    return [...this.all()].map(([name, value]) => ({ name, value }));
  }
}

function cookieFrom(headers: unknown): string | null {
  if (!headers) return null;
  if (Array.isArray(headers)) return (headers.find(([k]) => String(k).toLowerCase() === 'cookie')?.[1] as string | undefined) ?? null;
  if (typeof headers === 'object' && !(headers instanceof Headers)) {
    const entry = Object.entries(headers as Record<string, string>).find(([k]) => k.toLowerCase() === 'cookie');
    return entry?.[1] ?? null;
  }
  return null;
}

export class NextRequest extends Request {
  readonly nextUrl: URL;
  readonly cookies: RequestCookies;
  constructor(input: string | URL | Request, init?: RequestInit) {
    const url = typeof input === 'string' && input.startsWith('/') ? `http://localhost${input}` : input;
    super(url, init);
    this.nextUrl = new URL(this.url);
    // У браузері Cookie — заборонений заголовок запиту: Request його відкидає, тож читаємо з init напряму.
    const raw = init?.headers ? new Headers(init.headers as HeadersInit) : null;
    const cookie = this.headers.get('cookie') ?? cookieFrom(init?.headers) ?? raw?.get('cookie') ?? null;
    this.cookies = new RequestCookies(cookie);
  }
}

export class NextResponse extends Response {
  static override json(body: unknown, init?: ResponseInit): NextResponse {
    const headers = new Headers(init?.headers);
    if (!headers.has('content-type')) headers.set('content-type', 'application/json');
    return new NextResponse(JSON.stringify(body), { ...init, headers });
  }
  static override redirect(url: string | URL, status: number | ResponseInit = 307): NextResponse {
    const code = typeof status === 'number' ? status : (status.status ?? 307);
    return new NextResponse(null, { status: code, headers: { location: String(url) } });
  }
  static next(init?: { headers?: HeadersInit; request?: { headers?: Headers } }): NextResponse {
    const headers = new Headers(init?.headers);
    headers.set('x-middleware-next', '1');
    return new NextResponse(null, { status: 200, headers });
  }
  static rewrite(url: string | URL): NextResponse {
    return new NextResponse(null, { status: 200, headers: { 'x-middleware-rewrite': String(url) } });
  }
}
