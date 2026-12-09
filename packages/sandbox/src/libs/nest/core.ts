/** '@nestjs/core': NestFactory, Reflector, токени глобальних енхансерів. */
import type { DynamicModule, Type } from './common.js';
import { Container, NestApplication } from './container.js';

export { Reflector } from './common.js';
export { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE, NestApplication } from './container.js';

export const NestFactory = {
  async create(module: Type | DynamicModule, _options?: unknown): Promise<NestApplication> {
    const container = new Container();
    await container.scan(module);
    await container.initAll();
    return new NestApplication(container);
  },
  async createApplicationContext(module: Type | DynamicModule): Promise<NestApplication> {
    const app = await NestFactory.create(module);
    await app.init();
    return app;
  },
};
