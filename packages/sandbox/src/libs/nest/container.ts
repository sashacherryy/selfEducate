/**
 * DI-контейнер і конвеєр обробки запиту, сумісні з NestJS за поведінкою:
 *  - провайдери: клас, useValue, useClass, useFactory (+inject), useExisting;
 *  - модулі: imports/exports, @Global, динамічні модулі (forRoot);
 *  - запит: guards → interceptors → pipes → handler → interceptors → exception filters.
 */
import { from, isObservable, lastValueFrom, Observable, of } from 'rxjs';
import { mergeMap } from 'rxjs/operators';
import {
  ForbiddenException,
  HttpException,
  META,
  NotFoundException,
  Reflector,
  STATUS_TEXT,
  type ArgumentMetadata,
  type DynamicModule,
  type ExecutionContext,
  type InjectionToken,
  type ModuleMetadata,
  type ParamDefinition,
  type Provider,
  type RouteDefinition,
  type Type,
} from './common.js';

export const APP_GUARD = 'APP_GUARD';
export const APP_PIPE = 'APP_PIPE';
export const APP_INTERCEPTOR = 'APP_INTERCEPTOR';
export const APP_FILTER = 'APP_FILTER';
const MULTI = new Set<InjectionToken>([APP_GUARD, APP_PIPE, APP_INTERCEPTOR, APP_FILTER]);

type ProviderDef =
  | { kind: 'class'; token: InjectionToken; useClass: Type }
  | { kind: 'value'; token: InjectionToken; value: unknown }
  | { kind: 'factory'; token: InjectionToken; factory: (...a: any[]) => unknown; inject: (InjectionToken | { token: InjectionToken; optional: boolean })[] }
  | { kind: 'existing'; token: InjectionToken; existing: InjectionToken };

export function tokenName(token: unknown): string {
  if (typeof token === 'function') return token.name || 'анонімний клас';
  if (typeof token === 'symbol') return token.toString();
  return String(token);
}

function normalizeProvider(p: Provider): ProviderDef {
  if (typeof p === 'function') return { kind: 'class', token: p, useClass: p };
  if ('useValue' in p) return { kind: 'value', token: p.provide, value: p.useValue };
  if ('useClass' in p) return { kind: 'class', token: p.provide, useClass: p.useClass };
  if ('useFactory' in p) return { kind: 'factory', token: p.provide, factory: p.useFactory, inject: p.inject ?? [] };
  if ('useExisting' in p) return { kind: 'existing', token: p.provide, existing: p.useExisting };
  throw new Error(`Некоректний провайдер: ${JSON.stringify(p)}`);
}

export interface Overrides {
  providers: Map<InjectionToken, Provider>;
  enhancers: Map<unknown, unknown>;
}

export class ModuleRef {
  readonly providers = new Map<InjectionToken, ProviderDef>();
  readonly multi = new Map<InjectionToken, ProviderDef[]>();
  readonly instances = new Map<InjectionToken, unknown>();
  readonly exports = new Set<InjectionToken>();
  readonly reExported: ModuleRef[] = [];
  readonly imports: ModuleRef[] = [];
  readonly controllers: Type[] = [];
  global = false;
  constructor(
    readonly metatype: Type,
    readonly container: Container,
  ) {}
  get name() {
    return this.metatype.name;
  }
}

export class Container {
  readonly modules = new Map<Type, ModuleRef>();
  readonly globals: ModuleRef[] = [];
  root!: ModuleRef;
  private resolving = new Set<unknown>();
  private enhancerCache = new Map<unknown, unknown>();

  constructor(readonly overrides: Overrides = { providers: new Map(), enhancers: new Map() }) {}

  async scan(entry: Type | DynamicModule): Promise<void> {
    this.root = await this.addModule(entry);
  }

  private async addModule(entry: Type | DynamicModule | Promise<DynamicModule>): Promise<ModuleRef> {
    const resolved = await entry;
    if (!resolved) throw new Error('Модуль у imports — undefined. Можливо, циклічний імпорт файлів або забули export?');
    const metatype = typeof resolved === 'function' ? resolved : resolved.module;
    const existing = this.modules.get(metatype);
    if (existing && typeof resolved === 'function') return existing;
    const staticMeta = (Reflect.getMetadata(META.module, metatype) as ModuleMetadata | undefined) ?? (typeof resolved === 'function' ? undefined : {});
    if (!staticMeta) throw new Error(`Клас ${metatype.name} використано як модуль, але він не має декоратора @Module()`);
    const dynamic: Partial<DynamicModule> = typeof resolved === 'function' ? {} : resolved;
    const meta: ModuleMetadata = {
      imports: [...(staticMeta.imports ?? []), ...(dynamic.imports ?? [])],
      controllers: [...(staticMeta.controllers ?? []), ...(dynamic.controllers ?? [])],
      providers: [...(staticMeta.providers ?? []), ...(dynamic.providers ?? [])],
      exports: [...(staticMeta.exports ?? []), ...(dynamic.exports ?? [])],
    };
    const ref = existing ?? new ModuleRef(metatype, this);
    this.modules.set(metatype, ref);
    ref.global = Boolean(dynamic.global || Reflect.getMetadata(META.global, metatype));
    if (ref.global) this.globals.push(ref);

    for (const p of meta.providers ?? []) {
      const def = normalizeProvider(this.overrides.providers.get(typeof p === 'function' ? p : p.provide) ?? p);
      if (MULTI.has(def.token)) ref.multi.set(def.token, [...(ref.multi.get(def.token) ?? []), def]);
      else ref.providers.set(def.token, def);
    }
    ref.providers.set(metatype, { kind: 'class', token: metatype, useClass: metatype });
    for (const c of meta.controllers ?? []) {
      if (!Reflect.getMetadata(META.controller, c)) throw new Error(`Клас ${c.name} у controllers не має декоратора @Controller()`);
      ref.controllers.push(c);
    }
    for (const imp of meta.imports ?? []) ref.imports.push(await this.addModule(imp));
    for (const e of meta.exports ?? []) {
      const imported = ref.imports.find((m) => m.metatype === e || (typeof e === 'object' && e !== null && 'module' in e && m.metatype === (e as DynamicModule).module));
      if (imported) ref.reExported.push(imported);
      else if (typeof e === 'object' && e !== null && 'provide' in e) ref.exports.add((e as { provide: InjectionToken }).provide);
      else ref.exports.add(e as InjectionToken);
    }
    return ref;
  }

  /** Де шукати токен із контексту модуля: власні провайдери → експорти імпортів → глобальні модулі. */
  private lookup(token: InjectionToken, ref: ModuleRef, visited = new Set<ModuleRef>()): ModuleRef | null {
    if (ref.providers.has(token)) return ref;
    for (const imp of ref.imports) {
      const found = this.exported(token, imp, visited);
      if (found) return found;
    }
    for (const g of this.globals) {
      if (g === ref) continue;
      const found = this.exported(token, g, visited);
      if (found) return found;
    }
    return null;
  }

  private exported(token: InjectionToken, ref: ModuleRef, visited: Set<ModuleRef>): ModuleRef | null {
    if (visited.has(ref)) return null;
    visited.add(ref);
    if (ref.exports.has(token) && ref.providers.has(token)) return ref;
    if (ref.exports.has(token)) {
      const inner = this.lookup(token, ref, visited);
      if (inner) return inner;
    }
    for (const re of ref.reExported) {
      const found = this.exported(token, re, visited);
      if (found) return found;
    }
    return null;
  }

  async get(token: InjectionToken, from: ModuleRef = this.root, optional = false): Promise<unknown> {
    if (token === Reflector) return (this.enhancerCache.get(Reflector) ?? this.enhancerCache.set(Reflector, new Reflector()).get(Reflector));
    const owner = this.lookup(token, from);
    if (!owner) {
      if (optional) return undefined;
      throw new Error(`Nest could not find ${tokenName(token)} element (this provider does not exist in the current context)`);
    }
    return this.instantiate(owner, token);
  }

  /** Шукає провайдер у всіх модулях (як app.get(X) без strict). */
  async getAnywhere(token: InjectionToken): Promise<unknown> {
    if (token === Reflector) return this.get(Reflector);
    for (const ref of this.modules.values()) if (ref.providers.has(token)) return this.instantiate(ref, token);
    throw new Error(`Nest could not find ${tokenName(token)} element (this provider does not exist in the current context)`);
  }

  private async instantiate(ref: ModuleRef, token: InjectionToken): Promise<unknown> {
    if (ref.instances.has(token)) return ref.instances.get(token);
    const def = ref.providers.get(token)!;
    const value = await this.create(def, ref);
    ref.instances.set(token, value);
    return value;
  }

  async create(def: ProviderDef, ref: ModuleRef): Promise<unknown> {
    switch (def.kind) {
      case 'value':
        return def.value;
      case 'existing':
        return this.resolveDep(def.existing, ref, 'useExisting', 0, [def.existing], false);
      case 'factory': {
        const args = [];
        for (const [i, dep] of def.inject.entries()) {
          const token = typeof dep === 'object' && dep !== null && 'token' in dep ? dep.token : dep;
          const optional = typeof dep === 'object' && dep !== null && 'optional' in dep ? dep.optional : false;
          args.push(await this.resolveDep(token as InjectionToken, ref, tokenName(def.token), i, def.inject.map((d) => (typeof d === 'object' && d && 'token' in d ? d.token : d)) as InjectionToken[], optional));
        }
        return def.factory(...args);
      }
      case 'class':
        return this.construct(def.useClass, ref, def.token);
    }
  }

  async construct(cls: Type, ref: ModuleRef, token: unknown = cls): Promise<unknown> {
    if (this.resolving.has(token)) {
      throw new Error(`Циклічна залежність: ${[...this.resolving].map(tokenName).join(' → ')} → ${tokenName(token)}. Розірвіть цикл (виділіть спільний сервіс) або використайте forwardRef().`);
    }
    this.resolving.add(token);
    try {
      const paramTypes = (Reflect.getMetadata('design:paramtypes', cls) as InjectionToken[] | undefined) ?? [];
      const injected = (Reflect.getMetadata(META.inject, cls) as Record<number, InjectionToken> | undefined) ?? {};
      const optional = new Set((Reflect.getMetadata(META.optional, cls) as number[] | undefined) ?? []);
      const count = Math.max(paramTypes.length, cls.length, ...Object.keys(injected).map((k) => Number(k) + 1));
      const tokens: InjectionToken[] = Array.from({ length: count }, (_, i) => injected[i] ?? paramTypes[i]!);
      const args = [];
      for (let i = 0; i < count; i++) args.push(await this.resolveDep(tokens[i], ref, cls.name, i, tokens, optional.has(i)));
      const instance = new cls(...args) as Record<string | symbol, unknown>;
      const props = (Reflect.getMetadata('nest:inject-props', cls) as Record<string | symbol, InjectionToken> | undefined) ?? {};
      for (const key of Reflect.ownKeys(props)) instance[key] = await this.resolveDep(props[key]!, ref, cls.name, 0, [props[key]!], false);
      return instance;
    } finally {
      this.resolving.delete(token);
    }
  }

  private async resolveDep(token: InjectionToken | undefined, ref: ModuleRef, owner: string, index: number, all: (InjectionToken | undefined)[], optional: boolean) {
    const fail = () => {
      const list = all.map((t, i) => (i === index ? '?' : t ? tokenName(t) : '?')).join(', ');
      const what = token === undefined || token === Object ? 'dependency' : tokenName(token);
      const hint =
        token === undefined || token === Object
          ? '\nПідказка: тип залежності невідомий — для інтерфейсів і рядкових токенів потрібен @Inject(TOKEN).'
          : `\nПідказка: додайте ${what} у providers модуля ${ref.name} або імпортуйте модуль, який його експортує (exports).`;
      return new Error(
        `Nest can't resolve dependencies of the ${owner} (${list}). Please make sure that the argument ${what} at index [${index}] is available in the ${ref.name} context.${hint}`,
      );
    };
    if (token === undefined || token === Object) {
      if (optional) return undefined;
      throw fail();
    }
    if (token === Reflector) return this.get(Reflector);
    const ref2 = token as unknown as { forwardRef?: () => InjectionToken };
    if (ref2.forwardRef) token = ref2.forwardRef();
    const owner2 = this.lookup(token, ref);
    if (!owner2) {
      if (optional) return undefined;
      throw fail();
    }
    return this.instantiate(owner2, token);
  }

  /** Гард/пайп/інтерсептор/фільтр: екземпляр як є або клас, створений через DI. */
  async enhancer(item: unknown, ref: ModuleRef): Promise<any> {
    const overridden = this.overrides.enhancers.get(item);
    if (overridden !== undefined) return overridden;
    if (typeof item !== 'function') return item;
    if (this.enhancerCache.has(item)) return this.enhancerCache.get(item);
    const owner = this.lookup(item as Type, ref);
    const instance = owner ? await this.instantiate(owner, item as Type) : await this.construct(item as Type, ref);
    this.enhancerCache.set(item, instance);
    return instance;
  }

  async multiInstances(token: InjectionToken): Promise<unknown[]> {
    const out: unknown[] = [];
    for (const ref of this.modules.values()) {
      for (const def of ref.multi.get(token) ?? []) {
        const value = def.kind === 'class' ? await this.enhancer(def.useClass, ref) : await this.create(def, ref);
        out.push(value);
      }
    }
    return out;
  }

  private initDone = false;
  async initAll(): Promise<void> {
    if (this.initDone) return;
    this.initDone = true;
    for (const ref of this.modules.values()) {
      for (const token of ref.providers.keys()) await this.instantiate(ref, token);
      for (const c of ref.controllers) await this.controller(c, ref);
    }
    for (const ref of this.modules.values()) {
      for (const inst of ref.instances.values()) {
        const hook = (inst as { onModuleInit?: () => unknown } | null)?.onModuleInit;
        if (typeof hook === 'function') await hook.call(inst);
      }
    }
    for (const ref of this.modules.values()) {
      for (const inst of ref.instances.values()) {
        const hook = (inst as { onApplicationBootstrap?: () => unknown } | null)?.onApplicationBootstrap;
        if (typeof hook === 'function') await hook.call(inst);
      }
    }
  }

  async destroyAll(): Promise<void> {
    for (const ref of this.modules.values()) {
      for (const inst of ref.instances.values()) {
        const hook = (inst as { onModuleDestroy?: () => unknown } | null)?.onModuleDestroy;
        if (typeof hook === 'function') await hook.call(inst);
      }
    }
  }

  private controllerInstances = new Map<Type, unknown>();
  async controller(cls: Type, ref: ModuleRef): Promise<unknown> {
    if (!this.controllerInstances.has(cls)) this.controllerInstances.set(cls, await this.construct(cls, ref));
    return this.controllerInstances.get(cls);
  }
}

// ---------- HTTP-конвеєр ----------

export interface InjectRequest {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
}

export interface InjectResponse {
  status: number;
  body: any;
  headers: Record<string, string>;
  text: string;
}

interface Route {
  method: string;
  pattern: RegExp;
  keys: string[];
  controller: Type;
  module: ModuleRef;
  handlerName: string | symbol;
  path: string;
}

function joinPath(...parts: string[]): string {
  const p = parts
    .map((s) => s.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/');
  return `/${p}`;
}

function compilePath(path: string): { pattern: RegExp; keys: string[] } {
  const keys: string[] = [];
  const re = path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\\?:(\w+)/g, (_m, k: string) => {
    keys.push(k);
    return '([^/]+)';
  }).replace(/\*/g, '.*');
  return { pattern: new RegExp(`^${re}/?$`), keys };
}

export class HttpResponseStub {
  statusCode = 200;
  headers: Record<string, string> = {};
  body: unknown = undefined;
  sent = false;
  status(code: number) {
    this.statusCode = code;
    return this;
  }
  setHeader(name: string, value: string) {
    this.headers[name.toLowerCase()] = value;
    return this;
  }
  header(name: string, value: string) {
    return this.setHeader(name, value);
  }
  json(body: unknown) {
    this.body = body;
    this.sent = true;
    return this;
  }
  send(body: unknown) {
    return this.json(body);
  }
}

export class NestApplication {
  private globalPrefix = '';
  private globalPipes: unknown[] = [];
  private globalGuards: unknown[] = [];
  private globalInterceptors: unknown[] = [];
  private globalFilters: unknown[] = [];
  private routes: Route[] = [];
  private initialized = false;

  constructor(readonly container: Container) {}

  setGlobalPrefix(prefix: string) {
    this.globalPrefix = prefix;
    return this;
  }
  useGlobalPipes(...pipes: unknown[]) {
    this.globalPipes.push(...pipes);
    return this;
  }
  useGlobalGuards(...guards: unknown[]) {
    this.globalGuards.push(...guards);
    return this;
  }
  useGlobalInterceptors(...items: unknown[]) {
    this.globalInterceptors.push(...items);
    return this;
  }
  useGlobalFilters(...items: unknown[]) {
    this.globalFilters.push(...items);
    return this;
  }
  enableCors() {
    return this;
  }

  /** Як у Nest: синхронно повертає вже створений екземпляр провайдера. */
  get<T = any>(token: InjectionToken | Type<T>): T {
    if (token === Reflector) return new Reflector() as T;
    for (const ref of this.container.modules.values()) {
      if (ref.instances.has(token)) return ref.instances.get(token) as T;
    }
    throw new Error(`Nest could not find ${tokenName(token)} element (this provider does not exist in the current context)`);
  }

  resolve<T = any>(token: InjectionToken | Type<T>): Promise<T> {
    return this.container.getAnywhere(token) as Promise<T>;
  }

  async init(): Promise<this> {
    if (this.initialized) return this;
    await this.container.initAll();
    this.routes = [];
    for (const ref of this.container.modules.values()) {
      for (const controller of ref.controllers) {
        const { prefix } = Reflect.getMetadata(META.controller, controller) as { prefix: string };
        const defs = (Reflect.getMetadata(META.routes, controller) as RouteDefinition[] | undefined) ?? [];
        for (const d of defs) {
          const path = joinPath(this.globalPrefix, prefix, d.path);
          const { pattern, keys } = compilePath(path);
          this.routes.push({ method: d.method, pattern, keys, controller, module: ref, handlerName: d.handler, path });
        }
      }
    }
    this.initialized = true;
    return this;
  }

  async listen(_port?: number | string) {
    await this.init();
    return this.getHttpServer();
  }

  async close() {
    await this.container.destroyAll();
  }

  getHttpServer() {
    return { __nestApp: this };
  }

  /** Виконує запит без мережі (аналог supertest / fastify.inject). */
  async inject(req: InjectRequest): Promise<InjectResponse> {
    await this.init();
    const url = new URL(req.url, 'http://localhost');
    const method = req.method.toUpperCase();
    const headers = Object.fromEntries(Object.entries(req.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    const request: Record<string, unknown> = {
      method,
      url: url.pathname + url.search,
      path: url.pathname,
      headers,
      query: Object.fromEntries(url.searchParams),
      params: {},
      body: req.body,
      ip: '127.0.0.1',
    };
    const response = new HttpResponseStub();
    const route = this.routes.find((r) => (r.method === method || r.method === 'ALL') && r.pattern.test(url.pathname));
    let controller: Type | null = null;
    let handler: Function | null = null;
    let module = this.container.root;

    try {
      if (!route) throw new NotFoundException(`Cannot ${method} ${url.pathname}`);
      const m = route.pattern.exec(url.pathname)!;
      request.params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1]!)]));
      controller = route.controller;
      module = route.module;
      const instance = (await this.container.controller(route.controller, route.module)) as Record<string | symbol, Function>;
      handler = instance[route.handlerName as string]!;
      const ctx = context(request, response, controller, handler);

      // 1. Guards
      const guards = [...(await this.container.multiInstances(APP_GUARD)), ...this.globalGuards, ...metaList(META.guards, controller), ...metaList(META.guards, handler)];
      for (const g of guards) {
        const guard = await this.container.enhancer(g, module);
        const allowed = await toPromise(guard.canActivate(ctx));
        if (!allowed) throw new ForbiddenException('Forbidden resource');
      }

      // 2. Interceptors навколо (3) pipes + (4) handler
      const interceptors = [
        ...(await this.container.multiInstances(APP_INTERCEPTOR)),
        ...this.globalInterceptors,
        ...metaList(META.interceptors, controller),
        ...metaList(META.interceptors, handler),
      ];
      const pipes = [...(await this.container.multiInstances(APP_PIPE)), ...this.globalPipes, ...metaList(META.pipes, controller), ...metaList(META.pipes, handler)];
      const callHandler = async () => {
        const args = await this.resolveArgs(route, controller!, handler!, request, response, ctx, pipes, module);
        return handler!.apply(instance, args);
      };
      let next: Observable<unknown> = new Observable((sub) => {
        callHandler().then(
          (v) => {
            if (isObservable(v)) v.subscribe(sub);
            else {
              sub.next(v);
              sub.complete();
            }
          },
          (e) => sub.error(e),
        );
      });
      for (const item of [...interceptors].reverse()) {
        const interceptor = await this.container.enhancer(item, module);
        const inner = next;
        next = from(Promise.resolve(interceptor.intercept(ctx, { handle: () => inner }))).pipe(mergeMap((o) => (isObservable(o) ? o : of(o))));
      }
      const result = await lastValueFrom(next, { defaultValue: undefined });
      if (!response.sent) {
        const code = (Reflect.getMetadata(META.httpCode, handler) as number | undefined) ?? (method === 'POST' ? 201 : 200);
        if (response.statusCode === 200) response.statusCode = code;
        response.body = result;
      }
      for (const [k, v] of (Reflect.getMetadata(META.headers, handler) as [string, string][] | undefined) ?? []) response.setHeader(k, v);
    } catch (exception) {
      await this.handleException(exception, request, response, controller, handler, module);
    }
    const body = response.body;
    return {
      status: response.statusCode,
      body: body === undefined ? {} : body,
      headers: response.headers,
      text: body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body),
    };
  }

  private async resolveArgs(route: Route, controller: Type, handler: Function, req: Record<string, any>, res: HttpResponseStub, ctx: ExecutionContext, pipes: unknown[], module: ModuleRef) {
    const defs = ((Reflect.getMetadata(META.args, controller) as Record<string | symbol, ParamDefinition[]> | undefined) ?? {})[route.handlerName] ?? [];
    const types = (Reflect.getMetadata('design:paramtypes', controller.prototype, route.handlerName) as Type[] | undefined) ?? [];
    const args: unknown[] = [];
    for (const def of defs) {
      let value: unknown;
      switch (def.type) {
        case 'body':
          value = def.data ? (req.body as Record<string, unknown> | undefined)?.[def.data] : req.body;
          break;
        case 'param':
          value = def.data ? req.params[def.data] : req.params;
          break;
        case 'query':
          value = def.data ? req.query[def.data] : req.query;
          break;
        case 'headers':
          value = def.data ? req.headers[def.data.toLowerCase()] : req.headers;
          break;
        case 'req':
          value = req;
          break;
        case 'res':
          value = res;
          break;
        case 'ip':
          value = req.ip;
          break;
        case 'custom':
          value = def.factory!(def.data, ctx);
          break;
      }
      if (def.type === 'body' || def.type === 'param' || def.type === 'query' || def.type === 'custom') {
        const metadata: ArgumentMetadata = { type: def.type, metatype: types[def.index], data: def.data };
        for (const p of [...(def.type === 'custom' ? [] : pipes), ...def.pipes]) {
          const pipe = await this.container.enhancer(p, module);
          value = await pipe.transform(value, metadata);
        }
      }
      args[def.index] = value;
    }
    return args;
  }

  private async handleException(exception: unknown, req: unknown, res: HttpResponseStub, controller: Type | null, handler: Function | null, module: ModuleRef) {
    const filters = [
      ...(handler ? metaList(META.filters, handler) : []),
      ...(controller ? metaList(META.filters, controller) : []),
      ...this.globalFilters,
      ...(await this.container.multiInstances(APP_FILTER)),
    ];
    for (const f of filters) {
      const filter = await this.container.enhancer(f, module);
      const types = (Reflect.getMetadata(META.catch, filter.constructor) as Type[] | undefined) ?? [];
      if (types.length === 0 || types.some((t) => exception instanceof t)) {
        const host = context(req, res, controller, handler);
        await filter.catch(exception, host);
        return;
      }
    }
    if (exception instanceof HttpException) {
      const r = exception.getResponse();
      res.status(exception.getStatus()).json(typeof r === 'string' ? { statusCode: exception.getStatus(), message: r } : r);
    } else {
      console.log(`[Nest] ERROR ${exception instanceof Error ? exception.message : String(exception)}`);
      res.status(500).json({ statusCode: 500, message: STATUS_TEXT[500] ?? 'Internal server error' });
      (res as unknown as { error: unknown }).error = exception;
    }
  }
}

function metaList(key: string, target: object): unknown[] {
  return (Reflect.getMetadata(key, target) as unknown[] | undefined) ?? [];
}

function context(req: unknown, res: unknown, cls: Type | null, handler: Function | null): ExecutionContext {
  return {
    getClass: () => cls as any,
    getHandler: () => handler as Function,
    getArgs: () => [req, res] as any,
    getArgByIndex: (i: number) => [req, res][i] as any,
    getType: () => 'http' as any,
    switchToHttp: () => ({ getRequest: () => req as any, getResponse: () => res as any, getNext: () => undefined as any }),
  };
}

async function toPromise(value: unknown): Promise<unknown> {
  if (isObservable(value)) return lastValueFrom(value);
  return value;
}
