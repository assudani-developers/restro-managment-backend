import { CallHandler, ExecutionContext, HttpException, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { Observable, tap } from 'rxjs';
import { recordError } from './error-log';

// Database errors the Prisma filter turns into ordinary 4xx answers.
const EXPECTED_PRISMA = new Set(['P2002', 'P2003', 'P2025']);

/**
 * True for failures that are our fault, not bad input or no access. 503 is left
 * out: it means a printer or outside service is not there, and staff already
 * see that message.
 */
export function isServerFault(err: unknown): boolean {
  if (err instanceof HttpException) return err.getStatus() >= 500 && err.getStatus() !== 503;
  const e = err as { code?: string; status?: number } | null;
  if (e?.code && EXPECTED_PRISMA.has(e.code)) return false;
  return !(typeof e?.status === 'number' && e.status < 500);
}

@Injectable()
export class ErrorInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      tap({
        error: (err: unknown) => {
          if (context.getType() !== 'http' || !isServerFault(err)) return;
          const req = context.switchToHttp().getRequest<Request>();
          // The route pattern, not the URL: URLs can carry guest tokens.
          const route = (req.route as { path?: string } | undefined)?.path ?? 'unknown route';
          recordError({
            source: 'server',
            message: err instanceof Error ? err.message : String(err),
            where: `${req.method} ${route}`,
            stack: err instanceof Error ? err.stack : undefined,
          });
        },
      }),
    );
  }
}
