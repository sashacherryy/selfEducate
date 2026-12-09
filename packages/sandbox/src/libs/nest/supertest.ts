/**
 * 'supertest' для пісочниці: той самий ланцюжок request(app.getHttpServer()).get('/x').expect(200),
 * але без мережі — запит одразу йде в конвеєр Nest-застосунку.
 */
import type { InjectResponse, NestApplication } from './container.js';

type Server = { __nestApp: NestApplication } | NestApplication;

class TestRequest implements PromiseLike<InjectResponse> {
  private headers: Record<string, string> = {};
  private body: unknown;
  private expectations: ((res: InjectResponse) => void)[] = [];
  private search = new URLSearchParams();

  constructor(
    private readonly app: NestApplication,
    private readonly method: string,
    private readonly url: string,
  ) {}

  set(name: string | Record<string, string>, value?: string) {
    if (typeof name === 'object') Object.assign(this.headers, name);
    else this.headers[name] = value ?? '';
    return this;
  }
  auth(token: string, options?: { type: 'bearer' }) {
    if (options?.type === 'bearer') this.headers.authorization = `Bearer ${token}`;
    return this;
  }
  query(params: Record<string, string | number | boolean>) {
    for (const [k, v] of Object.entries(params)) this.search.set(k, String(v));
    return this;
  }
  send(body: unknown) {
    this.body = body;
    return this;
  }
  expect(statusOrFn: number | ((res: InjectResponse) => void), body?: unknown) {
    if (typeof statusOrFn === 'function') this.expectations.push(statusOrFn);
    else {
      this.expectations.push((res) => {
        if (res.status !== statusOrFn) {
          throw new Error(`expected ${statusOrFn}, got ${res.status} — тіло відповіді: ${res.text}`);
        }
        if (body !== undefined) {
          const actual = typeof body === 'string' ? res.text : JSON.stringify(res.body);
          const expected = typeof body === 'string' ? body : JSON.stringify(body);
          if (actual !== expected) throw new Error(`expected body ${expected}, got ${actual}`);
        }
      });
    }
    return this;
  }

  private async execute(): Promise<InjectResponse> {
    const qs = this.search.toString();
    const url = qs ? `${this.url}${this.url.includes('?') ? '&' : '?'}${qs}` : this.url;
    const res = await this.app.inject({ method: this.method, url, headers: this.headers, body: this.body });
    for (const e of this.expectations) e(res);
    return res;
  }

  then<A = InjectResponse, B = never>(ok?: ((v: InjectResponse) => A | PromiseLike<A>) | null, fail?: ((e: unknown) => B | PromiseLike<B>) | null): Promise<A | B> {
    return this.execute().then(ok, fail);
  }
}

function appOf(server: Server): NestApplication {
  return '__nestApp' in server ? server.__nestApp : server;
}

export default function request(server: Server) {
  const app = appOf(server);
  const make = (method: string) => (url: string) => new TestRequest(app, method, url);
  return { get: make('GET'), post: make('POST'), put: make('PUT'), patch: make('PATCH'), delete: make('DELETE') };
}
