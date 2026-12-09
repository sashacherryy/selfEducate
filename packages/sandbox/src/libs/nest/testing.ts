/** '@nestjs/testing': Test.createTestingModule з overrideProvider/overrideGuard — як у справжньому Nest. */
import type { InjectionToken, ModuleMetadata, Provider, Type } from './common.js';
import { Module } from './common.js';
import { Container, NestApplication, type Overrides } from './container.js';

export class TestingModule extends NestApplication {
  createNestApplication(): NestApplication {
    return new NestApplication(this.container);
  }
}

class OverrideBy<T> {
  constructor(
    private readonly builder: TestingModuleBuilder,
    private readonly apply: (value: unknown, kind: 'value' | 'class' | 'factory') => void,
  ) {}
  useValue(value: unknown): TestingModuleBuilder {
    this.apply(value, 'value');
    return this.builder;
  }
  useClass(cls: Type): TestingModuleBuilder {
    this.apply(cls, 'class');
    return this.builder;
  }
  useFactory(options: { factory: (...args: any[]) => unknown; inject?: InjectionToken[] }): TestingModuleBuilder {
    this.apply(options, 'factory');
    return this.builder;
  }
  declare readonly _type?: T;
}

export class TestingModuleBuilder {
  private overrides: Overrides = { providers: new Map(), enhancers: new Map() };
  constructor(private readonly metadata: ModuleMetadata) {}

  overrideProvider<T = any>(token: InjectionToken): OverrideBy<T> {
    return new OverrideBy(this, (value, kind) => {
      const provider: Provider =
        kind === 'value'
          ? { provide: token, useValue: value }
          : kind === 'class'
            ? { provide: token, useClass: value as Type }
            : { provide: token, useFactory: (value as { factory: (...a: any[]) => unknown }).factory, inject: (value as { inject?: InjectionToken[] }).inject ?? [] };
      this.overrides.providers.set(token, provider);
    });
  }

  private enhancer(token: unknown) {
    return new OverrideBy(this, (value, kind) => {
      if (kind !== 'value') throw new Error('Для guard/pipe/interceptor/filter у пісочниці підтримується лише useValue');
      this.overrides.enhancers.set(token, value);
    });
  }
  overrideGuard(token: unknown) {
    return this.enhancer(token);
  }
  overrideInterceptor(token: unknown) {
    return this.enhancer(token);
  }
  overridePipe(token: unknown) {
    return this.enhancer(token);
  }
  overrideFilter(token: unknown) {
    return this.enhancer(token);
  }

  async compile(): Promise<TestingModule> {
    class RootTestModule {}
    Module(this.metadata)(RootTestModule);
    const container = new Container(this.overrides);
    await container.scan(RootTestModule);
    const module = new TestingModule(container);
    await container.initAll();
    return module;
  }
}

export const Test = {
  createTestingModule(metadata: ModuleMetadata): TestingModuleBuilder {
    return new TestingModuleBuilder(metadata);
  },
};
