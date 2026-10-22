import { BadRequestException, Body, Controller, Delete, Get, HttpException, HttpStatus, Logger, Param, Patch, Post, Req, ServiceUnavailableException, UnauthorizedException, UseGuards } from '@nestjs/common';
import { IsBoolean, IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import type { Request } from 'express';
import { DatabaseService } from '../database/database.service.js';
import { AuthGuard } from '../common/auth.guard.js';
import { MailService } from './mail.service.js';

class RegisterDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(160) company_name?: string;
  @IsEmail() @MaxLength(190) email!: string;
  @IsString() @MinLength(10) @MaxLength(100) password!: string;
}
class LoginDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(1) password!: string;
}
class VerifyRegistrationDto {
  @IsString() @Matches(/^[a-f0-9]{64}$/i) token!: string;
}
class ResendRegistrationDto {
  @IsEmail() @MaxLength(190) email!: string;
}
class CompanyProfileDto {
  @IsString() @MinLength(2) @MaxLength(160) company_name!: string;
  @IsOptional() @IsBoolean() offers_delivery?: boolean;
  @IsOptional() @IsString() @MaxLength(500) payment_instructions?: string;
}
class StaffInvitationDto {
  @IsEmail() @MaxLength(190) email!: string;
}
class AcceptStaffInvitationDto {
  @IsString() @Matches(/^[a-f0-9]{64}$/i) token!: string;
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsString() @MinLength(10) @MaxLength(100) password!: string;
}
class ChangePasswordDto {
  @IsString() @MinLength(1) @MaxLength(100) current_password!: string;
  @IsString() @MinLength(10) @MaxLength(100) new_password!: string;
}
class ForgotPasswordDto {
  @IsEmail() @MaxLength(190) email!: string;
}
class ResetPasswordDto {
  @IsString() @Matches(/^[a-f0-9]{64}$/i) token!: string;
  @IsString() @MinLength(10) @MaxLength(100) password!: string;
}

@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);
  private readonly attempts = new Map<string, { count: number; since: number }>();
  private readonly resetAttempts = new Map<string, { count: number; since: number }>();
  private readonly registrationAttempts = new Map<string, { count: number; since: number }>();
  private readonly verificationAttempts = new Map<string, { count: number; since: number }>();
  private readonly resendAttempts = new Map<string, { count: number; since: number }>();
  private readonly passwordChangeAttempts = new Map<string, { count: number; since: number }>();
  constructor(private readonly db: DatabaseService, private readonly jwt: JwtService, private readonly mail: MailService) {}

  @Post('register')
  async register(@Body() input: RegisterDto, @Req() request: Request) {
    const email = input.email.toLowerCase().trim();
    const genericMessage = 'Se o email estiver disponível, receberás um link de confirmação.';
    this.enforceRateLimit(this.registrationAttempts, request.ip ?? 'unknown', 5, 'Aguarda 15 minutos antes de pedir outro link.');
    const [existing] = await this.db.rows('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
    if (existing) return { data: { message: genericMessage } };

    const passwordHash = await bcrypt.hash(input.password, 12);
    const token = randomBytes(32).toString('hex');
    const tokenHash = this.hashRegistrationToken(token);
    const name = input.name.trim();
    const companyName = input.company_name?.trim() || name;
    await this.db.execute(
      `INSERT INTO pending_registrations (email, name, company_name, password_hash, token_hash, attempts, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, 0, DATE_ADD(NOW(), INTERVAL 24 HOUR), NOW())
       ON DUPLICATE KEY UPDATE name = VALUES(name), company_name = VALUES(company_name), password_hash = VALUES(password_hash),
       token_hash = VALUES(token_hash), attempts = 0, expires_at = VALUES(expires_at), created_at = NOW()`,
      [email, name, companyName, passwordHash, tokenHash],
    );
    try {
      await this.mail.sendRegistrationLink(email, companyName, this.registrationUrl(token));
    } catch {
      await this.db.execute('DELETE FROM pending_registrations WHERE email = ?', [email]);
      throw new ServiceUnavailableException('Não foi possível enviar o link agora. Tenta novamente mais tarde.');
    }
    return { data: { message: genericMessage } };
  }

  @Post('register/resend')
  async resendRegistration(@Body() input: ResendRegistrationDto, @Req() request: Request) {
    this.enforceRateLimit(this.resendAttempts, request.ip ?? 'unknown', 5, 'Aguarda 15 minutos antes de pedir outro link.');
    const email = input.email.toLowerCase().trim();
    const [pending] = await this.db.rows(
      'SELECT email, company_name FROM pending_registrations WHERE email = ? LIMIT 1', [email],
    );
    if (pending) await this.sendRegistrationLink(pending.email, pending.company_name);
    return { data: { message: 'Se existir um registo pendente, receberás um novo link de confirmação.' } };
  }

  @Post('register/verify')
  async verifyRegistration(@Body() input: VerifyRegistrationDto, @Req() request: Request) {
    this.enforceRateLimit(this.verificationAttempts, request.ip ?? 'unknown', 10, 'Aguarda antes de tentar confirmar novamente.');
    const tokenHash = this.hashRegistrationToken(input.token);

    const user = await this.db.transaction(async (connection) => {
      const [pendingRows] = await connection.execute<any[]>(
        'SELECT * FROM pending_registrations WHERE token_hash = ? AND expires_at > NOW() FOR UPDATE', [tokenHash],
      );
      const pending = pendingRows[0];
      if (!pending) return null;
      const email = String(pending.email);

      const [plans] = await connection.execute<any[]>('SELECT id FROM plans WHERE slug = ? AND is_active = 1', ['free']);
      if (!plans[0]) throw new BadRequestException('O plano Free não está configurado.');
      try {
        const [inserted] = await connection.execute<any>(
          "INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'OWNER')",
          [pending.name, email, pending.password_hash],
        );
        const userId = inserted.insertId as number;
        await connection.execute('INSERT INTO user_subscriptions (user_id, plan_id) VALUES (?, ?)', [userId, plans[0].id]);
        await connection.execute('INSERT INTO company_profiles (user_id, company_name) VALUES (?, ?)', [userId, pending.company_name]);
        await connection.execute('DELETE FROM pending_registrations WHERE email = ?', [email]);
        return { id: userId, name: pending.name, email, role: 'OWNER', company_name: pending.company_name, company_logo_url: null, avatar_url: null };
      } catch (error: any) {
        if (error?.code === 'ER_DUP_ENTRY') {
          await connection.execute('DELETE FROM pending_registrations WHERE email = ?', [email]);
          return null;
        }
        throw error;
      }
    });

    if (!user) throw new BadRequestException('Este link é inválido ou expirou. Entra com o teu email e palavra-passe para receber outro.');
    return { data: await this.session(user) };
  }

  @Post('login')
  async login(@Body() input: LoginDto, @Req() request: Request) {
    const ip = request.ip ?? 'unknown';
    const now = Date.now();
    const attempt = this.attempts.get(ip);
    if (attempt && now - attempt.since < 15 * 60_000 && attempt.count >= 10) {
      throw new UnauthorizedException('Demasiadas tentativas. Aguarda 15 minutos.');
    }
    if (!attempt || now - attempt.since >= 15 * 60_000) this.attempts.set(ip, { count: 0, since: now });
    const [user] = await this.db.rows(
        `SELECT u.id, u.name, u.email, u.password_hash, u.role, u.status, u.company_owner_id, p.company_name,
        p.logo_url AS company_logo_url, p.profile_image_url AS avatar_url, p.offers_delivery, p.payment_instructions
         FROM users u LEFT JOIN company_profiles p ON p.user_id = COALESCE(u.company_owner_id, u.id) WHERE u.email = ? LIMIT 1`,
      [input.email.toLowerCase().trim()],
    );
    const valid = user && user.status === 'ACTIVE' && await bcrypt.compare(input.password, user.password_hash);
    if (!valid) {
      if (!user) {
        const [pending] = await this.db.rows(
          'SELECT email, password_hash, company_name FROM pending_registrations WHERE email = ? LIMIT 1',
          [input.email.toLowerCase().trim()],
        );
        if (pending && await bcrypt.compare(input.password, pending.password_hash)) {
          await this.sendRegistrationLink(pending.email, pending.company_name);
          this.attempts.delete(ip);
          return { data: { verificationRequired: true, message: 'O teu email ainda não foi confirmado. Enviámos um novo link de confirmação.' } };
        }
      }
      const current = this.attempts.get(ip)!;
      current.count += 1;
      throw new UnauthorizedException('Email ou senha incorretos.');
    }
    this.attempts.delete(ip);
    return { data: await this.session({ id: user.id, name: user.name, email: user.email, role: user.role, company_owner_id: user.company_owner_id, company_name: user.company_name, company_logo_url: user.company_logo_url, avatar_url: user.avatar_url, offers_delivery: user.offers_delivery, payment_instructions: user.payment_instructions }) };
  }

  @Post('logout')
  @UseGuards(AuthGuard)
  logout() { return { data: { message: 'Sessão terminada.' } }; }

  @Post('forgot-password')
  async forgotPassword(@Body() input: ForgotPasswordDto, @Req() request: Request) {
    const ip = request.ip ?? 'unknown';
    const now = Date.now();
    const attempt = this.resetAttempts.get(ip);
    if (attempt && now - attempt.since < 15 * 60_000 && attempt.count >= 5) {
      throw new HttpException('Aguarda 15 minutos antes de pedir outro link.', HttpStatus.TOO_MANY_REQUESTS);
    }
    if (!attempt || now - attempt.since >= 15 * 60_000) this.resetAttempts.set(ip, { count: 0, since: now });
    this.resetAttempts.get(ip)!.count += 1;

    const genericMessage = 'Se existir uma conta com esse email, receberás um link de recuperação.';
    const [user] = await this.db.rows(
      "SELECT id, email FROM users WHERE email = ? AND status = 'ACTIVE' LIMIT 1",
      [input.email.toLowerCase().trim()],
    );
    if (!user) return { data: { message: genericMessage } };

    const token = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + 20 * 60_000);
    await this.db.execute(
      'INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)',
      [user.id, tokenHash, expiresAt],
    );

    const frontendUrl = process.env.FRONTEND_URL ?? 'http://localhost:5173';
    const resetUrl = new URL('/reset-password', frontendUrl);
    resetUrl.searchParams.set('token', token);
    try {
      await this.mail.sendPasswordReset(user.email, resetUrl.toString());
      await this.db.execute('DELETE FROM password_reset_tokens WHERE user_id = ? AND token_hash <> ?', [user.id, tokenHash]);
    } catch {
      await this.db.execute('DELETE FROM password_reset_tokens WHERE token_hash = ?', [tokenHash]);
      this.logger.error('Não foi possível enviar email de recuperação.');
    }
    return { data: { message: genericMessage } };
  }

  @Post('reset-password')
  async resetPassword(@Body() input: ResetPasswordDto) {
    const tokenHash = createHash('sha256').update(input.token).digest('hex');
    const passwordHash = await bcrypt.hash(input.password, 12);
    await this.db.transaction(async (connection) => {
      const [tokens] = await connection.execute<any[]>(
        `SELECT id, user_id FROM password_reset_tokens
         WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW() FOR UPDATE`, [tokenHash],
      );
      const reset = tokens[0];
      if (!reset) throw new BadRequestException('Este link é inválido ou expirou. Pede um novo link de recuperação.');
      await connection.execute("UPDATE users SET password_hash = ? WHERE id = ? AND status = 'ACTIVE'", [passwordHash, reset.user_id]);
      await connection.execute('DELETE FROM password_reset_tokens WHERE user_id = ?', [reset.user_id]);
    });
    return { data: { message: 'Palavra-passe redefinida. Já podes iniciar sessão.' } };
  }

  @Get('me')
  @UseGuards(AuthGuard)
  me(@Req() request: Request & { user: any }) { return { data: request.user }; }

  @Patch('profile')
  @UseGuards(AuthGuard)
  async updateProfile(@Body() input: CompanyProfileDto, @Req() request: Request & { user: any }) {
    if (request.user.role !== 'OWNER') throw new UnauthorizedException('Apenas o dono pode alterar as definições do restaurante.');
    const companyName = input.company_name.trim();
    const paymentInstructions = input.payment_instructions == null
      ? request.user.payment_instructions ?? null
      : input.payment_instructions.trim() || null;
    await this.db.execute(
      `INSERT INTO company_profiles (user_id, company_name, offers_delivery, payment_instructions) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE company_name = VALUES(company_name), offers_delivery = VALUES(offers_delivery), payment_instructions = VALUES(payment_instructions)`,
      [request.user.id, companyName, input.offers_delivery ?? request.user.offers_delivery ?? false, paymentInstructions],
    );
    return { data: { company_name: companyName, offers_delivery: input.offers_delivery ?? request.user.offers_delivery ?? false, payment_instructions: paymentInstructions } };
  }

  @Post('staff/invitations')
  @UseGuards(AuthGuard)
  async inviteStaff(@Body() input: StaffInvitationDto, @Req() request: Request & { user: any }) {
    if (request.user.role !== 'OWNER') throw new UnauthorizedException('Apenas o dono pode convidar funcionários.');
    const email = input.email.toLowerCase().trim();
    const [existing] = await this.db.rows('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
    if (existing) throw new BadRequestException('Este email já está associado a uma conta.');
    const token = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await this.db.execute(
      `INSERT INTO staff_invitations (company_owner_id, email, token_hash, expires_at)
       VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL 48 HOUR))
       ON DUPLICATE KEY UPDATE token_hash = VALUES(token_hash), expires_at = VALUES(expires_at), created_at = NOW()`,
      [request.user.id, email, tokenHash],
    );
    const inviteUrl = new URL('/accept-invitation', process.env.FRONTEND_URL ?? 'http://localhost:5173');
    inviteUrl.searchParams.set('token', token);
    try {
      await this.mail.sendStaffInvitation(email, request.user.company_name ?? request.user.name, inviteUrl.toString());
    } catch (error) {
      await this.db.execute('DELETE FROM staff_invitations WHERE token_hash = ?', [tokenHash]);
      throw error;
    }
    return { data: { message: 'Convite enviado.' } };
  }

  @Post('staff/accept')
  async acceptStaffInvitation(@Body() input: AcceptStaffInvitationDto) {
    const tokenHash = createHash('sha256').update(input.token).digest('hex');
    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await this.db.transaction(async (connection) => {
      const [rows] = await connection.execute<any[]>(
        `SELECT id, company_owner_id, email FROM staff_invitations
         WHERE token_hash = ? AND expires_at > NOW() FOR UPDATE`, [tokenHash],
      );
      const invitation = rows[0];
      if (!invitation) return null;
      const [inserted] = await connection.execute<any>(
        "INSERT INTO users (name, email, password_hash, role, company_owner_id) VALUES (?, ?, ?, 'STAFF', ?)",
        [input.name.trim(), invitation.email, passwordHash, invitation.company_owner_id],
      );
      await connection.execute('DELETE FROM staff_invitations WHERE id = ?', [invitation.id]);
      const [owners] = await connection.execute<any[]>(
        'SELECT u.name AS owner_name, p.company_name, p.offers_delivery FROM users u LEFT JOIN company_profiles p ON p.user_id = u.id WHERE u.id = ?',
        [invitation.company_owner_id],
      );
      return { id: inserted.insertId, name: input.name.trim(), email: invitation.email, role: 'STAFF', company_owner_id: invitation.company_owner_id, company_name: owners[0]?.company_name ?? owners[0]?.owner_name, offers_delivery: owners[0]?.offers_delivery };
    });
    if (!user) throw new BadRequestException('Este convite é inválido ou expirou.');
    return { data: await this.session(user) };
  }

  @Get('staff')
  @UseGuards(AuthGuard)
  async listStaff(@Req() request: Request & { user: any }) {
    if (request.user.role !== 'OWNER') throw new UnauthorizedException('Apenas o dono pode gerir funcionários.');
    const data = await this.db.rows(
      `SELECT id, name, email, status, created_at FROM users
       WHERE company_owner_id = ? AND role = 'STAFF' ORDER BY name`, [request.user.id],
    );
    return { data };
  }

  @Delete('staff/:id')
  @UseGuards(AuthGuard)
  async removeStaff(@Param('id') id: string, @Req() request: Request & { user: any }) {
    if (request.user.role !== 'OWNER') throw new UnauthorizedException('Apenas o dono pode gerir funcionários.');
    const result = await this.db.execute(
      "DELETE FROM users WHERE id = ? AND company_owner_id = ? AND role = 'STAFF'", [Number(id), request.user.id],
    );
    if (!result.affectedRows) throw new BadRequestException('Funcionário não encontrado.');
    return { data: { message: 'Acesso removido.' } };
  }

  @Post('change-password')
  @UseGuards(AuthGuard)
  async changePassword(@Body() input: ChangePasswordDto, @Req() request: Request & { user: { id: number } }) {
    const userId = Number(request.user.id);
    const key = String(userId);
    this.enforceRateLimit(this.passwordChangeAttempts, key, 5, 'Demasiadas tentativas. Aguarda 15 minutos.');
    const [user] = await this.db.rows(
      "SELECT password_hash FROM users WHERE id = ? AND status = 'ACTIVE' LIMIT 1", [userId],
    );
    if (!user) throw new UnauthorizedException('Sessão inválida. Inicia sessão novamente.');
    if (!await bcrypt.compare(input.current_password, user.password_hash)) {
      throw new BadRequestException('A palavra-passe atual está incorreta.');
    }
    if (await bcrypt.compare(input.new_password, user.password_hash)) {
      throw new BadRequestException('Escolhe uma palavra-passe diferente da atual.');
    }

    const passwordHash = await bcrypt.hash(input.new_password, 12);
    await this.db.transaction(async (connection) => {
      await connection.execute('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, userId]);
      await connection.execute('DELETE FROM password_reset_tokens WHERE user_id = ?', [userId]);
    });
    this.passwordChangeAttempts.delete(key);
    return { data: { message: 'Palavra-passe alterada com sucesso.' } };
  }

  private async session(user: { id: number; name: string; email: string; role: string; company_owner_id?: number | null; company_name?: string | null; company_logo_url?: string | null; avatar_url?: string | null; offers_delivery?: boolean; payment_instructions?: string | null }) {
    const accessToken = await this.jwt.signAsync({ sub: user.id });
    return { user, accessToken };
  }

  private hashRegistrationToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private registrationUrl(token: string) {
    const url = new URL('/confirm-email', process.env.FRONTEND_URL ?? 'http://localhost:5173');
    url.searchParams.set('token', token);
    return url.toString();
  }

  private async sendRegistrationLink(email: string, companyName: string) {
    const token = randomBytes(32).toString('hex');
    const tokenHash = this.hashRegistrationToken(token);
    await this.db.execute(
      'UPDATE pending_registrations SET token_hash = ?, expires_at = DATE_ADD(NOW(), INTERVAL 24 HOUR) WHERE email = ?',
      [tokenHash, email],
    );
    await this.mail.sendRegistrationLink(email, companyName, this.registrationUrl(token));
  }

  private enforceRateLimit(store: Map<string, { count: number; since: number }>, key: string, max: number, message: string) {
    const now = Date.now();
    const current = store.get(key);
    if (current && now - current.since < 15 * 60_000 && current.count >= max) {
      throw new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);
    }
    if (!current || now - current.since >= 15 * 60_000) store.set(key, { count: 1, since: now });
    else current.count += 1;
  }
}
