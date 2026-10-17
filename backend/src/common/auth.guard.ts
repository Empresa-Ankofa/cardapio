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
      'SELECT id, name, email, role, status FROM users WHERE id = ? LIMIT 1', [payload.sub],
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
