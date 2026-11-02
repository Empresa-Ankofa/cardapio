import { CanActivate, ExecutionContext, Injectable, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DatabaseService } from '../database/database.service.js';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly db: DatabaseService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest();
    const token = request.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (!token) throw new UnauthorizedException('Autenticação necessária.');
    let payload: { sub: number };
    try { payload = await this.jwt.verifyAsync<{ sub: number }>(token); }
    catch { throw new UnauthorizedException('Sessão inválida ou expirada.'); }
    const [user] = await this.db.rows(
        `SELECT u.id, u.name, u.email, u.role, u.status, u.company_owner_id, u.admin_permissions,
        u.can_view_dashboard, u.can_manage_menus, u.can_manage_orders, u.can_view_reports,
        p.company_name, p.logo_url AS company_logo_url, p.profile_image_url AS avatar_url, p.offers_delivery, p.accepts_cash, p.accepts_postpaid, p.payment_instructions
         FROM users u LEFT JOIN company_profiles p ON p.user_id = COALESCE(u.company_owner_id, u.id)
         WHERE u.id = ? LIMIT 1`, [payload.sub],
    );
    if (!user || user.status !== 'ACTIVE') throw new UnauthorizedException('Conta indisponível.');
    let adminPermissions: string[] = [];
    if (Array.isArray(user.admin_permissions)) adminPermissions = user.admin_permissions;
    else if (typeof user.admin_permissions === 'string') {
      try {
        const parsed = JSON.parse(user.admin_permissions);
        if (Array.isArray(parsed)) adminPermissions = parsed.filter((permission): permission is string => typeof permission === 'string');
      } catch { adminPermissions = []; }
    }
    request.user = {
      ...user,
      admin_permissions: adminPermissions,
      can_view_dashboard: Boolean(user.can_view_dashboard),
      can_manage_menus: Boolean(user.can_manage_menus),
      can_manage_orders: Boolean(user.can_manage_orders),
      can_view_reports: Boolean(user.can_view_reports),
      accepts_cash: Boolean(user.accepts_cash),
      accepts_postpaid: Boolean(user.accepts_postpaid),
    };
    return true;
  }
}

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (user?.role === 'ADMIN') return true;
    if (user?.role === 'PLATFORM_STAFF') {
      const route = `${request.baseUrl ?? ''}${request.route?.path ?? request.path}`;
      const method = String(request.method).toUpperCase();
      const permission = route.includes('requests') ? 'requests'
        : route.includes('plans') || route.includes('payment-methods') ? 'plans'
          : route.includes('users') ? 'users'
            : route.includes('staff') ? 'team'
              : route.includes('audit-logs') ? 'activity'
                : route.includes('reports') ? 'reports'
                : method === 'GET' && route.endsWith('dashboard') ? 'reports'
                  : null;
      if (permission && Array.isArray(user.admin_permissions) && user.admin_permissions.includes(permission)) return true;
    }
    throw new ForbiddenException('Não tens permissão para esta área da administração.');
  }
}
