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
        `SELECT u.id, u.name, u.email, u.role, u.status, u.company_owner_id,
        p.company_name, p.logo_url AS company_logo_url, p.profile_image_url AS avatar_url, p.offers_delivery, p.payment_instructions
         FROM users u LEFT JOIN company_profiles p ON p.user_id = COALESCE(u.company_owner_id, u.id)
         WHERE u.id = ? LIMIT 1`, [payload.sub],
    );
    if (!user || user.status !== 'ACTIVE') throw new UnauthorizedException('Conta indisponível.');
    request.user = user;
    return true;
  }
}

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const { user } = context.switchToHttp().getRequest();
    if (user?.role !== 'ADMIN') throw new ForbiddenException('Acesso reservado à administração.');
    return true;
  }
}
