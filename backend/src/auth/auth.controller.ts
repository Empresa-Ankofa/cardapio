import { BadRequestException, Body, Controller, Get, HttpException, HttpStatus, Logger, Patch, Post, Req, ServiceUnavailableException, UnauthorizedException, UseGuards } from '@nestjs/common';
import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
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
  @IsEmail() @MaxLength(190) email!: string;
  @IsString() @Matches(/^\d{6}$/) code!: string;
}
class CompanyProfileDto {
  @IsString() @MinLength(2) @MaxLength(160) company_name!: string;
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
  constructor(private readonly db: DatabaseService, private readonly jwt: JwtService, private readonly mail: MailService) {}

  @Post('register')
  async register(@Body() input: RegisterDto, @Req() request: Request) {
    const email = input.email.toLowerCase().trim();
    const genericMessage = 'Se o email estiver disponível, receberás um código de confirmação.';
    this.enforceRateLimit(this.registrationAttempts, request.ip ?? 'unknown', 5, 'Aguarda 15 minutos antes de pedir outro código.');
    const [existing] = await this.db.rows('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
    if (existing) return { data: { message: genericMessage } };

    const passwordHash = await bcrypt.hash(input.password, 12);
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const codeHash = this.hashRegistrationCode(email, code);
    const name = input.name.trim();
    const companyName = input.company_name?.trim() || name;
    await this.db.execute(
      `INSERT INTO pending_registrations (email, name, company_name, password_hash, code_hash, attempts, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, 0, DATE_ADD(NOW(), INTERVAL 15 MINUTE), NOW())
       ON DUPLICATE KEY UPDATE name = VALUES(name), company_name = VALUES(company_name), password_hash = VALUES(password_hash),
       code_hash = VALUES(code_hash), attempts = 0, expires_at = VALUES(expires_at), created_at = NOW()`,
      [email, name, companyName, passwordHash, codeHash],
    );
    try {
      await this.mail.sendRegistrationCode(email, companyName, code);
    } catch {
      await this.db.execute('DELETE FROM pending_registrations WHERE email = ?', [email]);
      throw new ServiceUnavailableException('Não foi possível enviar o código agora. Tenta novamente mais tarde.');
    }
    return { data: { message: genericMessage } };
  }

  @Post('register/verify')
  async verifyRegistration(@Body() input: VerifyRegistrationDto, @Req() request: Request) {
    const email = input.email.toLowerCase().trim();
    this.enforceRateLimit(this.verificationAttempts, request.ip ?? 'unknown', 10, 'Aguarda antes de tentar confirmar novamente.');
    const providedHash = this.hashRegistrationCode(email, input.code);

    const user = await this.db.transaction(async (connection) => {
      const [pendingRows] = await connection.execute<any[]>(
        'SELECT * FROM pending_registrations WHERE email = ? FOR UPDATE', [email],
      );
      const pending = pendingRows[0];
      if (!pending || new Date(pending.expires_at).getTime() <= Date.now() || Number(pending.attempts) >= 5) {
        if (pending) await connection.execute('DELETE FROM pending_registrations WHERE email = ?', [email]);
        return null;
      }

      const expected = Buffer.from(String(pending.code_hash), 'hex');
      const provided = Buffer.from(providedHash, 'hex');
      if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
        const attempts = Number(pending.attempts) + 1;
        if (attempts >= 5) await connection.execute('DELETE FROM pending_registrations WHERE email = ?', [email]);
        else await connection.execute('UPDATE pending_registrations SET attempts = ? WHERE email = ?', [attempts, email]);
        return null;
      }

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

    if (!user) throw new BadRequestException('O código é inválido ou expirou. Pede um novo código.');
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
      `SELECT u.id, u.name, u.email, u.password_hash, u.role, u.status, p.company_name,
       p.logo_url AS company_logo_url, p.profile_image_url AS avatar_url
       FROM users u LEFT JOIN company_profiles p ON p.user_id = u.id WHERE u.email = ? LIMIT 1`,
      [input.email.toLowerCase().trim()],
    );
    const valid = user && user.status === 'ACTIVE' && await bcrypt.compare(input.password, user.password_hash);
    if (!valid) {
      const current = this.attempts.get(ip)!;
      current.count += 1;
      throw new UnauthorizedException('Email ou senha incorretos.');
    }
    this.attempts.delete(ip);
    return { data: await this.session({ id: user.id, name: user.name, email: user.email, role: user.role, company_name: user.company_name, company_logo_url: user.company_logo_url, avatar_url: user.avatar_url }) };
  }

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
    const companyName = input.company_name.trim();
    await this.db.execute(
      `INSERT INTO company_profiles (user_id, company_name) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE company_name = VALUES(company_name)`, [request.user.id, companyName],
    );
    return { data: { company_name: companyName } };
  }

  private async session(user: { id: number; name: string; email: string; role: string; company_name?: string | null; company_logo_url?: string | null; avatar_url?: string | null }) {
    const accessToken = await this.jwt.signAsync({ sub: user.id });
    return { user, accessToken };
  }

  private hashRegistrationCode(email: string, code: string) {
    return createHmac('sha256', process.env.JWT_SECRET!).update(`${email}:${code}`).digest('hex');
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
