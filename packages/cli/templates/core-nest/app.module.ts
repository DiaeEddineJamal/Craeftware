/*
 * Craeftware core: the Nest application's root module. Do not edit (CLAUDE.md): the modules come
 * from custom/modules (generated into core/modules by `craeftware generate`).
 */
import { Module, type DynamicModule } from '@nestjs/common';
import type { Engine } from '@craeftware/api';
import { MODULES } from './modules/index.js';
import { EngineModule } from './nest.js';

@Module({})
export class AppModule {
  static register(engine: Engine): DynamicModule {
    return { module: AppModule, imports: [EngineModule.register(engine), ...MODULES] };
  }
}
