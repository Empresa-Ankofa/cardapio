import { CallHandler, ExecutionContext, HttpException, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import { catchError, tap, throwError } from 'rxjs';
import { AuditLogService } from './audit-log.service.js';

type AuditRequest = Request & {
  user?: { id?: number; name?: string; email?: string; role?: string };
  file?: { originalname: string; mimetype: string; size: number };
};

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly audit: AuditLogService) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const http = context.switchToHttp();
    const request = http.getRequest<AuditRequest>();
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method.toUpperCase())) return next.handle();
    const response = http.getResponse<Response>();
    const method = request.method.toUpperCase();
    const route = this.routePath(request);

    return next.handle().pipe(
      tap(result => this.record(request, route, method, 'SUCCESS', response.statusCode || 200, result)),
      catchError(error => {
        const status = error instanceof HttpException ? error.getStatus() : response.statusCode || 500;
        this.record(request, route, method, 'FAILURE', status, undefined, error);
        return throwError(() => error);
      }),
    );
  }

  private record(
    request: AuditRequest,
    route: string,
    method: string,
    outcome: 'SUCCESS' | 'FAILURE',
    httpStatus: number,
    result?: unknown,
    error?: unknown,
  ) {
    const resultData = (result as { data?: Record<string, any> } | undefined)?.data;
    const resultUser = resultData?.user;
    const actor = request.user ?? resultUser ?? {};
    const body = request.body && typeof request.body === 'object' ? request.body as Record<string, unknown> : {};
    const params = request.params ?? {};
    const entityId = params.id ?? params.menuId ?? resultData?.id ?? resultData?.code ?? resultUser?.id ?? null;
    const details: Record<string, unknown> = { input: body };
    if (request.file) details.file = {
      type: request.file.mimetype,
      size: request.file.size,
    };
    if (error) details.failure = error instanceof Error ? error.message : 'Request failed';

    this.audit.record({
      actorUserId: actor.id ? Number(actor.id) : null,
      actorName: actor.name ?? (typeof body.name === 'string' ? body.name : null),
      actorEmail: actor.email ?? (typeof body.email === 'string' ? body.email : null),
      actorRole: actor.role ?? null,
      action: `${method} ${route}`,
      method,
      route,
      entityType: this.entityType(route),
      entityId: entityId === null ? null : String(entityId),
      outcome,
      httpStatus,
      ipAddress: request.ip ?? null,
      userAgent: request.get('user-agent')?.slice(0, 512) ?? null,
      details,
      createdAt: new Date(),
    });
  }

  private routePath(request: AuditRequest) {
    const routePattern = request.route?.path;
    const routePart = Array.isArray(routePattern) ? routePattern[0] : routePattern;
    const path = routePart ?? request.path;
    const fullPath = path.startsWith('/api/') || !request.baseUrl
      ? path
      : `${request.baseUrl}${path.startsWith('/') ? '' : '/'}${path}`;
    return (`/${fullPath}`).replace(/\/+/g, '/').replace(/^\/api(?=\/|$)/, '') || '/';
  }

  private entityType(route: string) {
      if (route.includes('/orders')) return 'order';
      if (route.includes('/auth/staff')) return 'user';
      if (route.includes('/auth/admin/staff')) return 'user';
    if (route.startsWith('/uploads/')) return 'upload';
    if (route.includes('/categories')) return 'category';
    if (route.includes('/items')) return 'item';
    if (route.includes('/menus')) return 'menu';
    if (route.includes('/users')) return 'user';
    if (route.includes('/plans')) return 'plan';
    if (route.includes('/requests')) return 'request';
    if (route.includes('/auth/profile') || route.includes('/auth/change-password')) return 'profile';
    if (route.startsWith('/auth/')) return 'account';
    return 'system';
  }
}