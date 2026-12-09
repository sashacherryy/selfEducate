/**
 * '@nestjs/common' для пісочниці: ті самі декоратори, винятки, пайпи й інтерфейси, що й у NestJS.
 * Реалізація спрощена (немає HTTP-сервера, middleware, scope), але DI, порядок конвеєра запиту
 * (guards → interceptors → pipes → handler → filters) і повідомлення про помилки — як у справжньому Nest.
 */
import 'reflect-metadata';

export const META = {
  injectable: 'nest:injectable',
  inject: 'nest:inject',
  optional: 'nest:optional',
  module: 'nest:module',
  global: 'nest:global',
  controller: 'nest:controller',
  routes: 'nest:routes',
  args: 'nest:args',
  httpCode: 'nest:http-code',
  guards: 'nest:guards',
  interceptors: 'nest:interceptors',
  pipes: 'nest:pipes',
  filters: 'nest:filters',
  catch: 'nest:catch',
  headers: 'nest:headers',
} as const;

// ---------- типи (як у @nestjs/common) ----------

export type Type<T = unknown> = new (...args: any[]) => T;
export type InjectionToken = string | symbol | Type | Function;
export type Provider =
  | Type
  | { provide: InjectionToken; useValue: unknown }
  | { provide: InjectionToken; useClass: Type }
  | { provide: InjectionToken; useFactory: (...args: any[]) => unknown; inject?: (InjectionToken | { token: InjectionToken; optional: boolean })[] }
  | { provide: InjectionToken; useExisting: InjectionToken };

export interface ModuleMetadata {
  imports?: (Type | DynamicModule | Promise<DynamicModule>)[];
  controllers?: Type[];
  providers?: Provider[];
  exports?: (InjectionToken | DynamicModule | Provider)[];
}

export interface DynamicModule extends ModuleMetadata {
  module: Type;
  global?: boolean;
}

export interface ArgumentMetadata {
  type: 'body' | 'query' | 'param' | 'custom';
  metatype?: Type | undefined;
  data?: string | undefined;
}

export interface PipeTransform<T = any, R = any> {
  transform(value: T, metadata: ArgumentMetadata): R | Promise<R>;
}

export interface HttpArgumentsHost {
  getRequest<T = any>(): T;
  getResponse<T = any>(): T;
  getNext<T = any>(): T;
}

export interface ArgumentsHost {
  getArgs<T extends any[] = any[]>(): T;
  getArgByIndex<T = any>(index: number): T;
  switchToHttp(): HttpArgumentsHost;
  getType<T extends string = string>(): T;
}

export interface ExecutionContext extends ArgumentsHost {
  getClass<T = any>(): Type<T>;
  getHandler(): Function;
}

export interface CanActivate {
  canActivate(context: ExecutionContext): boolean | Promise<boolean> | import('rxjs').Observable<boolean>;
}

export interface CallHandler<T = any> {
  handle(): import('rxjs').Observable<T>;
}

export interface NestInterceptor<T = any, R = any> {
  intercept(context: ExecutionContext, next: CallHandler<T>): import('rxjs').Observable<R> | Promise<import('rxjs').Observable<R>>;
}

export interface ExceptionFilter<T = any> {
  catch(exception: T, host: ArgumentsHost): any;
}

export interface OnModuleInit {
  onModuleInit(): any;
}
export interface OnModuleDestroy {
  onModuleDestroy(): any;
}
export interface OnApplicationBootstrap {
  onApplicationBootstrap(): any;
}

// ---------- службові ----------

function push(key: string, target: object, ...items: unknown[]) {
  const list = (Reflect.getOwnMetadata(key, target) as unknown[] | undefined) ?? [];
  Reflect.defineMetadata(key, [...list, ...items], target);
}

/** Декоратор, що працює і на класі, і на методі (як UseGuards у Nest). */
function classOrMethod(key: string, items: unknown[]) {
  return (target: object, _key?: string | symbol, descriptor?: PropertyDescriptor) => {
    push(key, descriptor ? (descriptor.value as object) : target, ...items);
    return descriptor as any;
  };
}

// ---------- DI ----------

export function Injectable(_options?: { scope?: unknown }): ClassDecorator {
  return (target) => Reflect.defineMetadata(META.injectable, true, target);
}

export function Inject(token: InjectionToken): any {
  return (target: object, key: string | symbol | undefined, index?: number) => {
    if (typeof index === 'number') {
      const map = { ...((Reflect.getOwnMetadata(META.inject, target) as Record<number, InjectionToken>) ?? {}) };
      map[index] = token;
      Reflect.defineMetadata(META.inject, map, target);
    } else if (key !== undefined) {
      const props = (Reflect.getOwnMetadata('nest:inject-props', target.constructor) as Record<string | symbol, InjectionToken>) ?? {};
      Reflect.defineMetadata('nest:inject-props', { ...props, [key]: token }, target.constructor);
    }
  };
}

export function Optional(): ParameterDecorator {
  return (target, _key, index) => {
    const set = new Set<number>((Reflect.getOwnMetadata(META.optional, target) as number[]) ?? []);
    set.add(index);
    Reflect.defineMetadata(META.optional, [...set], target);
  };
}

export function Module(metadata: ModuleMetadata): ClassDecorator {
  return (target) => Reflect.defineMetadata(META.module, metadata, target);
}

export function Global(): ClassDecorator {
  return (target) => Reflect.defineMetadata(META.global, true, target);
}

export function forwardRef(fn: () => unknown) {
  return { forwardRef: fn };
}

// ---------- контролери і маршрути ----------

export function Controller(prefixOrOptions?: string | { path?: string }): ClassDecorator {
  const prefix = typeof prefixOrOptions === 'string' ? prefixOrOptions : (prefixOrOptions?.path ?? '');
  return (target) => Reflect.defineMetadata(META.controller, { prefix }, target);
}

export interface RouteDefinition {
  method: string;
  path: string;
  handler: string | symbol;
}

function route(method: string) {
  return (path = ''): MethodDecorator =>
    (target, key) => {
      push(META.routes, target.constructor, { method, path, handler: key } satisfies RouteDefinition);
    };
}

export const Get = route('GET');
export const Post = route('POST');
export const Put = route('PUT');
export const Patch = route('PATCH');
export const Delete = route('DELETE');
export const All = route('ALL');

export function HttpCode(status: number): MethodDecorator {
  return (_t, _k, descriptor) => {
    Reflect.defineMetadata(META.httpCode, status, descriptor.value as object);
  };
}

export function Header(name: string, value: string): MethodDecorator {
  return (_t, _k, descriptor) => push(META.headers, descriptor.value as object, [name, value]);
}

export type ParamType = 'body' | 'param' | 'query' | 'headers' | 'req' | 'res' | 'custom' | 'ip';

export interface ParamDefinition {
  index: number;
  type: ParamType;
  data?: string;
  pipes: unknown[];
  factory?: (data: unknown, ctx: ExecutionContext) => unknown;
}

function param(type: ParamType) {
  return (dataOrPipe?: string | unknown, ...pipes: unknown[]): ParameterDecorator =>
    (target, key, index) => {
      if (key === undefined) return;
      const data = typeof dataOrPipe === 'string' ? dataOrPipe : undefined;
      const allPipes = typeof dataOrPipe === 'string' || dataOrPipe === undefined ? pipes : [dataOrPipe, ...pipes];
      const all = (Reflect.getOwnMetadata(META.args, target.constructor) as Record<string | symbol, ParamDefinition[]>) ?? {};
      Reflect.defineMetadata(META.args, { ...all, [key]: [...(all[key] ?? []), { index, type, data, pipes: allPipes }] }, target.constructor);
    };
}

export const Body = param('body');
export const Param = param('param');
export const Query = param('query');
export const Headers = param('headers');
export const Req = param('req');
export const Request = Req;
export const Res = param('res');
export const Response = Res;
export const Ip = param('ip');

export function createParamDecorator<TData = unknown>(factory: (data: TData, ctx: ExecutionContext) => unknown) {
  return (data?: TData, ...pipes: unknown[]): ParameterDecorator =>
    (target, key, index) => {
      if (key === undefined) return;
      const all = (Reflect.getOwnMetadata(META.args, target.constructor) as Record<string | symbol, ParamDefinition[]>) ?? {};
      const def: ParamDefinition = { index, type: 'custom', data: data as string | undefined, pipes, factory: factory as ParamDefinition['factory'] };
      Reflect.defineMetadata(META.args, { ...all, [key]: [...(all[key] ?? []), def] }, target.constructor);
    };
}

// ---------- енхансери ----------

export const UseGuards = (...guards: unknown[]) => classOrMethod(META.guards, guards);
export const UseInterceptors = (...interceptors: unknown[]) => classOrMethod(META.interceptors, interceptors);
export const UsePipes = (...pipes: unknown[]) => classOrMethod(META.pipes, pipes);
export const UseFilters = (...filters: unknown[]) => classOrMethod(META.filters, filters);

export function Catch(...exceptions: Type[]): ClassDecorator {
  return (target) => Reflect.defineMetadata(META.catch, exceptions, target);
}

export interface CustomDecorator<K = string> {
  (target: object, key?: string | symbol, descriptor?: PropertyDescriptor): any;
  KEY: K;
}

export function SetMetadata<K = string, V = unknown>(metadataKey: K, metadataValue: V): CustomDecorator<K> {
  const decorator = ((target: object, _key?: string | symbol, descriptor?: PropertyDescriptor) => {
    Reflect.defineMetadata(metadataKey, metadataValue, descriptor ? (descriptor.value as object) : target);
    return descriptor;
  }) as CustomDecorator<K>;
  decorator.KEY = metadataKey;
  return decorator;
}

export function applyDecorators(...decorators: ((...args: any[]) => any)[]) {
  return (target: object, key?: string | symbol, descriptor?: PropertyDescriptor) => {
    for (const d of decorators) d(target, key, descriptor);
    return descriptor;
  };
}

// ---------- Reflector ----------

export class Reflector {
  get<T = any>(key: unknown, target: object): T {
    return Reflect.getMetadata(key, target) as T;
  }
  getAllAndOverride<T = any>(key: unknown, targets: object[]): T {
    for (const t of targets) {
      const v = Reflect.getMetadata(key, t);
      if (v !== undefined) return v as T;
    }
    return undefined as T;
  }
  getAllAndMerge<T = any>(key: unknown, targets: object[]): T {
    const values = targets.map((t) => Reflect.getMetadata(key, t)).filter((v) => v !== undefined);
    if (values.every((v) => Array.isArray(v))) return values.flat() as T;
    if (values.every((v) => typeof v === 'object')) return Object.assign({}, ...values) as T;
    return values as T;
  }
  static createDecorator<T>() {
    const key = Symbol('reflector-decorator');
    const decorator = (value: T) => SetMetadata(key, value);
    (decorator as unknown as { KEY: symbol }).KEY = key;
    return decorator as ((value: T) => CustomDecorator<symbol>) & { KEY: symbol };
  }
}
Reflect.defineMetadata(META.injectable, true, Reflector);

// ---------- винятки ----------

export enum HttpStatus {
  OK = 200,
  CREATED = 201,
  ACCEPTED = 202,
  NO_CONTENT = 204,
  MOVED_PERMANENTLY = 301,
  FOUND = 302,
  NOT_MODIFIED = 304,
  BAD_REQUEST = 400,
  UNAUTHORIZED = 401,
  PAYMENT_REQUIRED = 402,
  FORBIDDEN = 403,
  NOT_FOUND = 404,
  METHOD_NOT_ALLOWED = 405,
  CONFLICT = 409,
  GONE = 410,
  PAYLOAD_TOO_LARGE = 413,
  UNPROCESSABLE_ENTITY = 422,
  TOO_MANY_REQUESTS = 429,
  INTERNAL_SERVER_ERROR = 500,
  NOT_IMPLEMENTED = 501,
  BAD_GATEWAY = 502,
  SERVICE_UNAVAILABLE = 503,
}

const STATUS_TEXT: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  410: 'Gone',
  413: 'Payload Too Large',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  501: 'Not Implemented',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
};

export class HttpException extends Error {
  constructor(
    private readonly response: string | Record<string, any>,
    private readonly status: number,
    readonly options?: { cause?: unknown; description?: string },
  ) {
    super(typeof response === 'string' ? response : String((response as { message?: unknown }).message ?? 'Http Exception'));
    this.name = new.target.name;
  }
  getStatus(): number {
    return this.status;
  }
  getResponse(): string | object {
    return this.response;
  }
}

function makeException(status: number) {
  return class extends HttpException {
    constructor(objectOrError?: string | object, descriptionOrOptions?: string | { description?: string; cause?: unknown }) {
      const description = typeof descriptionOrOptions === 'string' ? descriptionOrOptions : (descriptionOrOptions?.description ?? STATUS_TEXT[status]!);
      const body =
        objectOrError === undefined
          ? { message: STATUS_TEXT[status], statusCode: status }
          : typeof objectOrError === 'object'
            ? objectOrError
            : { message: objectOrError, error: description, statusCode: status };
      super(body as Record<string, any>, status, typeof descriptionOrOptions === 'object' ? descriptionOrOptions : undefined);
    }
  };
}

export class BadRequestException extends makeException(400) {}
export class UnauthorizedException extends makeException(401) {}
export class ForbiddenException extends makeException(403) {}
export class NotFoundException extends makeException(404) {}
export class MethodNotAllowedException extends makeException(405) {}
export class ConflictException extends makeException(409) {}
export class GoneException extends makeException(410) {}
export class PayloadTooLargeException extends makeException(413) {}
export class UnprocessableEntityException extends makeException(422) {}
export class InternalServerErrorException extends makeException(500) {}
export class NotImplementedException extends makeException(501) {}
export class ServiceUnavailableException extends makeException(503) {}

// ---------- пайпи ----------

@Injectable()
export class ParseIntPipe implements PipeTransform<string, number> {
  constructor(@Optional() private readonly options?: { optional?: boolean; errorHttpStatusCode?: number }) {}
  transform(value: string, _m: ArgumentMetadata): number {
    if ((value === undefined || value === null) && this.options?.optional) return value as unknown as number;
    if (typeof value === 'number' && Number.isInteger(value)) return value;
    if (!/^-?\d+$/.test(String(value))) throw new BadRequestException('Validation failed (numeric string is expected)');
    return parseInt(String(value), 10);
  }
}

@Injectable()
export class ParseFloatPipe implements PipeTransform<string, number> {
  transform(value: string): number {
    const n = Number(value);
    if (value === '' || value === undefined || !Number.isFinite(n)) throw new BadRequestException('Validation failed (numeric string is expected)');
    return n;
  }
}

@Injectable()
export class ParseBoolPipe implements PipeTransform<string, boolean> {
  transform(value: string | boolean): boolean {
    if (value === true || value === 'true') return true;
    if (value === false || value === 'false') return false;
    throw new BadRequestException('Validation failed (boolean string is expected)');
  }
}

@Injectable()
export class ParseUUIDPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
      throw new BadRequestException('Validation failed (uuid is expected)');
    }
    return value;
  }
}

@Injectable()
export class ParseEnumPipe implements PipeTransform<string, string> {
  constructor(private readonly enumType: Record<string, string | number>) {}
  transform(value: string): string {
    if (!Object.values(this.enumType).includes(value)) throw new BadRequestException('Validation failed (enum string is expected)');
    return value;
  }
}

export class DefaultValuePipe<T = any> implements PipeTransform<T | undefined, T> {
  constructor(private readonly defaultValue: T) {}
  transform(value: T | undefined): T {
    return value === undefined || value === null || (typeof value === 'number' && Number.isNaN(value)) ? this.defaultValue : value;
  }
}

// ---------- Logger ----------

export class Logger {
  constructor(private readonly context = 'App') {}
  log(message: unknown, ...rest: unknown[]) {
    console.log(`[Nest] LOG [${this.context}]`, message, ...rest);
  }
  error(message: unknown, ...rest: unknown[]) {
    console.log(`[Nest] ERROR [${this.context}]`, message, ...rest);
  }
  warn(message: unknown, ...rest: unknown[]) {
    console.log(`[Nest] WARN [${this.context}]`, message, ...rest);
  }
  debug(message: unknown, ...rest: unknown[]) {
    console.log(`[Nest] DEBUG [${this.context}]`, message, ...rest);
  }
}

export { STATUS_TEXT };
