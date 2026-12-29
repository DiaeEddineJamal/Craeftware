/*
 * Craeftware core: what a Nest project's modules stand on. Do not edit (CLAUDE.md).
 *
 * The engine is shared with Express (DECISIONS.md D59): its session and permission checks, its
 * collection actions and its error answers. Each module's generated controller is guarded by
 * EngineGuard, which runs the engine's own checks, and EngineErrors answers errors the way the
 * engine does (its messages, in the request's language).
 */
import {
  Catch,
  Global,
  HttpException,
  Inject,
  Injectable,
  Module,
  SetMetadata,
  type ArgumentsHost,
  type CanActivate,
  type DynamicModule,
  type ExceptionFilter,
  type ExecutionContext,
} from '@nestjs/common';
// a value import: Nest injects it by the class its decorator metadata names
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { Reflector } from '@nestjs/core';
import type { DocStatus, Engine } from '@craeftware/api';
import type { Request, Response } from 'express';

/** The engine, injected with `@Inject(ENGINE)`. */
export const ENGINE = Symbol('craeftware.engine');

/** A value per language (`{ fr, en, ar }`), or one language's value (`?locale=`). */
export type Localized<T> = T | Record<string, T>;

/**
 * What the API adds to every item: whether it is on the site (`_published`), whether a draft waits
 * (`_status`), its address there (`_slug`), and what an editor sends back to be warned of someone
 * else's change (`_base`).
 */
export type Entry = {
  id: number;
  slug: string | null;
  _published: boolean;
  _sort: number;
  _updatedAt: string;
  _status: DocStatus;
  _slug: string | null;
  _base: string;
};

const PERMISSION = 'craeftware:permission';
/** The permission a route needs (`collection:<name>`), checked by EngineGuard. */
export const Permission = (key: string) => SetMetadata(PERMISSION, key);

/** Signed in (the engine's session check), and the route's permission when it has one. */
@Injectable()
export class EngineGuard implements CanActivate {
  constructor(
    @Inject(ENGINE) private readonly engine: Engine,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    await this.engine.checkSession(req);
    const permission = this.reflector.get<string | undefined>(PERMISSION, context.getHandler());
    if (permission) this.engine.checkPermission(req, permission);
    return true;
  }
}

/** Errors answered as the engine answers them; Nest's own (an unknown route) as Nest does. */
@Catch()
export class EngineErrors implements ExceptionFilter {
  constructor(private readonly engine: Engine) {}

  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    if (error instanceof HttpException) {
      res.status(error.getStatus()).json(error.getResponse());
      return;
    }
    this.engine.errorHandler(error, http.getRequest<Request>(), res, () => {});
  }
}

/** Provides the engine to every module. */
@Global()
@Module({})
export class EngineModule {
  static register(engine: Engine): DynamicModule {
    return { module: EngineModule, providers: [{ provide: ENGINE, useValue: engine }], exports: [ENGINE] };
  }
}
