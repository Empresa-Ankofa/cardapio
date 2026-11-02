import { BadRequestException, Body, Controller, Delete, Get, HttpException, HttpStatus, Logger, Param, Patch, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import type { Request } from 'express';
import { DatabaseService } from '../database/database.service.js';
import { AuthGuard } from '../common/auth.guard.js';
import { generateInitialPassword } from '../common/initial-password.js';
import { MailService } from './mail.service.js';

class LoginDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(1) password!: string;
}
class PaymentMethodDto {
  @IsString() @IsIn(['IBAN', 'EXPRESS', 'OTHER']) method_type!: 'IBAN' | 'EXPRESS' | 'OTHER';
  @IsString() @MinLength(2) @MaxLength(120) label!: string;
  @IsString() @MinLength(2) @MaxLength(500) value!: string;
  @ValidateIf((method: PaymentMethodDto) => method.method_type === 'IBAN') @IsString() @MinLength(2) @MaxLength(120) account_holder?: string;
}
class CompanyProfileDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(160) company_name?: string;
  @IsOptional() @Transform(({ value }) => transformBoolean(value)) @IsBoolean() offers_delivery?: boolean;
  @IsOptional() @Transform(({ value }) => transformBoolean(value)) @IsBoolean() accepts_cash?: boolean;
  @IsOptional() @Transform(({ value }) => transformBoolean(value)) @IsBoolean() accepts_postpaid?: boolean;
  @IsOptional() @IsString() @MaxLength(500) payment_instructions?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => PaymentMethodDto) payment_methods?: PaymentMethodDto[];
}
class StaffInvitationDto {
  @IsEmail() @MaxLength(190) email!: string;
}
class StaffCreationDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsEmail() @MaxLength(190) email!: string;
  @IsOptional() @IsIn(['STAFF', 'MANAGER']) role?: 'STAFF' | 'MANAGER';
}
class StaffPermissionsDto {
  @IsOptional() @Transform(({ value }) => transformBoolean(value)) @IsBoolean() can_view_dashboard?: boolean;
  @IsOptional() @Transform(({ value }) => transformBoolean(value)) @IsBoolean() can_manage_menus?: boolean;
  @IsOptional() @Transform(({ value }) => transformBoolean(value)) @IsBoolean() can_manage_orders?: boolean;
  @IsOptional() @Transform(({ value }) => transformBoolean(value)) @IsBoolean() can_view_reports?: boolean;
}
const adminPermissionNames = ['dashboard', 'users', 'plans', 'payments', 'requests', 'reports', 'activity'] as const;
class AdminStaffInvitationDto {
  @IsEmail() @MaxLength(190) email!: string;
  @IsArray() @ArrayMaxSize(adminPermissionNames.length) @IsIn(adminPermissionNames, { each: true }) permissions!: string[];
}
class AcceptAdminInvitationDto {
  @IsString() @Matches(/^[a-f0-9]{64}$/i) token!: string;
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsString() @MinLength(4) @MaxLength(100) password!: string;
}
class AcceptStaffInvitationDto {
  @IsString() @Matches(/^[a-f0-9]{64}$/i) token!: string;
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsString() @MinLength(4) @MaxLength(100) password!: string;
}
class ChangePasswordDto {
  @IsString() @MinLength(1) @MaxLength(100) current_password!: string;
  @IsString() @MinLength(4) @MaxLength(100) new_password!: string;
}
class ForgotPasswordDto {
  @IsEmail() @MaxLength(190) email!: string;
}
class ResetPasswordDto {
  @IsString() @Matches(/^[a-f0-9]{64}$/i) token!: string;
  @IsString() @MinLength(4) @MaxLength(100) password!: string;
}

function transformBoolean(value: unknown) {
  if (value === true || value === 1 || value === '1' || value === 'true') return true;
  if (value === false || value === 0 || value === '0' || value === 'false') return false;
  return value;
}

@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);
  private readonly attempts = new Map<string, { count: number; since: number }>();
  private readonly resetAttempts = new Map<string, { count: number; since: number }>();
  private readonly passwordChangeAttempts = new Map<string, { count: number; since: number }>();
  constructor(private readonly db: DatabaseService, private readonly jwt: JwtService, private readonly mail: MailService) {}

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
        `SELECT u.id, u.name, u.email, u.password_hash, u.role, u.status, u.company_owner_id, u.admin_permissions,
         u.can_view_dashboard, u.can_manage_menus, u.can_manage_orders, u.can_view_reports, p.company_name,
         p.logo_url AS company_logo_url, p.profile_image_url AS avatar_url, p.offers_delivery, p.accepts_cash, p.accepts_postpaid, p.payment_instructions
         FROM users u LEFT JOIN company_profiles p ON p.user_id = COALESCE(u.company_owner_id, u.id) WHERE u.email = ? LIMIT 1`,
      [input.email.toLowerCase().trim()],
    );
    const valid = user && user.status === 'ACTIVE' && await bcrypt.compare(input.password, user.password_hash);
    if (!valid) {
      const current = this.attempts.get(ip)!;
      current.count += 1;
      throw new UnauthorizedException('Email ou senha incorretos.');
    }
    this.attempts.delete(ip);
    return { data: await this.session({ id: user.id, name: user.name, email: user.email, role: user.role, admin_permissions: user.admin_permissions, company_owner_id: user.company_owner_id, can_view_dashboard: user.can_view_dashboard, can_manage_menus: user.can_manage_menus, can_manage_orders: user.can_manage_orders, can_view_reports: user.can_view_reports, company_name: user.company_name, company_logo_url: user.company_logo_url, avatar_url: user.avatar_url, offers_delivery: user.offers_delivery, accepts_cash: user.accepts_cash, accepts_postpaid: user.accepts_postpaid, payment_instructions: user.payment_instructions }) };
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
    const ownerId = this.restaurantOwnerId(request.user);
    if (input.company_name === undefined && input.offers_delivery === undefined && input.accepts_cash === undefined && input.accepts_postpaid === undefined && input.payment_instructions === undefined && input.payment_methods === undefined) {
      throw new BadRequestException('Indica pelo menos uma definição para atualizar.');
    }
    const companyName = input.company_name?.trim() || request.user.company_name || request.user.name;
    const offersDelivery = input.offers_delivery ?? Boolean(request.user.offers_delivery);
    const acceptsCash = input.accepts_cash ?? Boolean(request.user.accepts_cash);
    const acceptsPostpaid = input.accepts_postpaid ?? Boolean(request.user.accepts_postpaid);
    const paymentInstructions = input.payment_instructions === undefined
      ? request.user.payment_instructions ?? null
      : input.payment_instructions?.trim() || null;
    const methods = input.payment_methods?.map((method) => ({
      type: method.method_type,
      label: method.label.trim(),
      value: method.value.trim(),
      accountHolder: method.method_type === 'IBAN' ? method.account_holder?.trim() ?? null : null,
    }));
    if (methods?.some(method => !method.label || !method.value || (method.type === 'IBAN' && !method.accountHolder))) {
      throw new BadRequestException('Preenche o nome e os dados de cada método de pagamento.');
    }
    await this.db.transaction(async (connection) => {
      await connection.execute('SELECT id FROM users WHERE id = ? FOR UPDATE', [ownerId]);
      await connection.execute(
        `INSERT INTO company_profiles (user_id, company_name, offers_delivery, accepts_cash, accepts_postpaid, payment_instructions) VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE company_name = VALUES(company_name), offers_delivery = VALUES(offers_delivery), accepts_cash = VALUES(accepts_cash), accepts_postpaid = VALUES(accepts_postpaid), payment_instructions = VALUES(payment_instructions)`,
        [ownerId, companyName, offersDelivery, acceptsCash, acceptsPostpaid, paymentInstructions],
      );
      if (methods) {
        await connection.execute('DELETE FROM company_payment_methods WHERE company_owner_id = ?', [ownerId]);
        for (const [index, method] of methods.entries()) {
          await connection.execute(
            `INSERT INTO company_payment_methods (company_owner_id, method_type, label, value, account_holder, sort_order)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [ownerId, method.type, method.label, method.value, method.accountHolder, index],
          );
        }
      }
    });
    return { data: { company_name: companyName, offers_delivery: offersDelivery, accepts_cash: acceptsCash, accepts_postpaid: acceptsPostpaid, payment_instructions: paymentInstructions } };
  }

  @Get('payment-methods')
  @UseGuards(AuthGuard)
  async paymentMethods(@Req() request: Request & { user: any }) {
    const ownerId = this.restaurantOwnerId(request.user);
    return { data: await this.db.rows(
      `SELECT id, method_type, label, value, account_holder, sort_order
       FROM company_payment_methods WHERE company_owner_id = ? ORDER BY sort_order, id`, [ownerId],
    ) };
  }

  @Post('staff')
  @UseGuards(AuthGuard)
  async createStaff(@Body() input: StaffCreationDto, @Req() request: Request & { user: any }) {
    const ownerId = this.restaurantOwnerId(request.user);
    const email = input.email.toLowerCase().trim();
    const [existing] = await this.db.rows('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
    if (existing) throw new BadRequestException('Este email já está associado a uma conta.');
    const initialPassword = generateInitialPassword();
    const passwordHash = await bcrypt.hash(initialPassword, 12);
    const role = input.role ?? 'STAFF';
    const result = await this.db.execute(
      'INSERT INTO users (name, email, password_hash, role, company_owner_id) VALUES (?, ?, ?, ?, ?)',
      [input.name.trim(), email, passwordHash, role, ownerId],
    );
    return { data: { id: result.insertId, name: input.name.trim(), email, role, initial_password: initialPassword } };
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
        'SELECT u.name AS owner_name, p.company_name, p.logo_url AS company_logo_url, p.offers_delivery FROM users u LEFT JOIN company_profiles p ON p.user_id = u.id WHERE u.id = ?',
        [invitation.company_owner_id],
      );
      return { id: inserted.insertId, name: input.name.trim(), email: invitation.email, role: 'STAFF', company_owner_id: invitation.company_owner_id, can_view_dashboard: false, can_manage_menus: false, can_manage_orders: true, can_view_reports: false, company_name: owners[0]?.company_name ?? owners[0]?.owner_name, company_logo_url: owners[0]?.company_logo_url, offers_delivery: owners[0]?.offers_delivery };
    });
    if (!user) throw new BadRequestException('Este convite é inválido ou expirou.');
    return { data: await this.session(user) };
  }

  @Get('staff')
  @UseGuards(AuthGuard)
  async listStaff(@Req() request: Request & { user: any }) {
    const ownerId = this.restaurantOwnerId(request.user);
    const data = await this.db.rows(
      `SELECT id, name, email, role, status, created_at, can_view_dashboard, can_manage_menus, can_manage_orders, can_view_reports FROM users
       WHERE company_owner_id = ? AND role IN ('STAFF', 'MANAGER') ORDER BY name`, [ownerId],
    );
    return { data: data.map((member) => ({
      ...member,
      can_view_dashboard: Boolean(member.can_view_dashboard),
      can_manage_menus: Boolean(member.can_manage_menus),
      can_manage_orders: Boolean(member.can_manage_orders),
      can_view_reports: Boolean(member.can_view_reports),
    })) };
  }

  @Patch('staff/:id/permissions')
  @UseGuards(AuthGuard)
  async updateStaffPermissions(@Param('id') id: string, @Body() input: StaffPermissionsDto, @Req() request: Request & { user: any }) {
    const ownerId = this.restaurantOwnerId(request.user);
    const [member] = await this.db.rows(
      `SELECT id, can_view_dashboard, can_manage_menus, can_manage_orders, can_view_reports
       FROM users WHERE id = ? AND company_owner_id = ? AND role = 'STAFF' LIMIT 1`, [Number(id), ownerId],
    );
    if (!member) throw new BadRequestException('Funcionário não encontrado.');
    const permissions = {
      can_view_dashboard: input.can_view_dashboard ?? Boolean(member.can_view_dashboard),
      can_manage_menus: input.can_manage_menus ?? Boolean(member.can_manage_menus),
      can_manage_orders: input.can_manage_orders ?? Boolean(member.can_manage_orders),
      can_view_reports: input.can_view_reports ?? Boolean(member.can_view_reports),
    };
    if (!Object.values(permissions).some(Boolean)) throw new BadRequestException('O funcionário precisa de pelo menos uma permissão.');
    await this.db.execute(
      `UPDATE users SET can_view_dashboard = ?, can_manage_menus = ?, can_manage_orders = ?, can_view_reports = ?
       WHERE id = ? AND company_owner_id = ? AND role = 'STAFF'`,
      [permissions.can_view_dashboard, permissions.can_manage_menus, permissions.can_manage_orders,
        permissions.can_view_reports, Number(id), ownerId],
    );
    return { data: { id: Number(id), ...permissions } };
  }

  @Delete('staff/:id')
  @UseGuards(AuthGuard)
  async removeStaff(@Param('id') id: string, @Req() request: Request & { user: any }) {
    const ownerId = this.restaurantOwnerId(request.user);
    if (Number(id) === Number(request.user.id)) throw new BadRequestException('Não podes remover o teu próprio acesso.');
    const result = await this.db.execute(
      "DELETE FROM users WHERE id = ? AND company_owner_id = ? AND role IN ('STAFF', 'MANAGER')", [Number(id), ownerId],
    );
    if (!result.affectedRows) throw new BadRequestException('Funcionário não encontrado.');
    return { data: { message: 'Acesso removido.' } };
  }

  @Post('admin/staff/invitations')
  @UseGuards(AuthGuard)
  async invitePlatformStaff(@Body() input: AdminStaffInvitationDto, @Req() request: Request & { user: any }) {
    if (request.user.role !== 'ADMIN') throw new UnauthorizedException('Apenas o admin principal pode convidar a equipa da plataforma.');
    if (!input.permissions.length) throw new BadRequestException('Seleciona pelo menos uma permissão para o membro.');
    const email = input.email.toLowerCase().trim();
    const [existingUser] = await this.db.rows('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
    if (existingUser) throw new BadRequestException('Este email já está associado a uma conta.');
    const token = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await this.db.execute(
      `INSERT INTO platform_staff_invitations (email, permissions, token_hash, expires_at)
       VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL 48 HOUR))
       ON DUPLICATE KEY UPDATE permissions = VALUES(permissions), token_hash = VALUES(token_hash),
       expires_at = VALUES(expires_at), created_at = NOW()`,
      [email, JSON.stringify([...new Set(input.permissions)]), tokenHash],
    );
    const inviteUrl = new URL('/accept-admin-invitation', process.env.FRONTEND_URL ?? 'http://localhost:5173');
    inviteUrl.searchParams.set('token', token);
    try { await this.mail.sendPlatformStaffInvitation(email, inviteUrl.toString()); }
    catch (error) {
      await this.db.execute('DELETE FROM platform_staff_invitations WHERE token_hash = ?', [tokenHash]);
      throw error;
    }
    return { data: { message: 'Convite administrativo enviado.' } };
  }

  @Post('admin/staff/accept')
  async acceptPlatformStaffInvitation(@Body() input: AcceptAdminInvitationDto) {
    const tokenHash = createHash('sha256').update(input.token).digest('hex');
    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await this.db.transaction(async (connection) => {
      const [rows] = await connection.execute<any[]>(
        'SELECT id, email, permissions FROM platform_staff_invitations WHERE token_hash = ? AND expires_at > NOW() FOR UPDATE', [tokenHash],
      );
      const invitation = rows[0];
      if (!invitation) return null;
      const permissions = typeof invitation.permissions === 'string' ? JSON.parse(invitation.permissions) : invitation.permissions;
      const [inserted] = await connection.execute<any>(
        "INSERT INTO users (name, email, password_hash, role, admin_permissions) VALUES (?, ?, ?, 'PLATFORM_STAFF', ?)",
        [input.name.trim(), invitation.email, passwordHash, JSON.stringify(permissions)],
      );
      await connection.execute('DELETE FROM platform_staff_invitations WHERE id = ?', [invitation.id]);
      return { id: inserted.insertId, name: input.name.trim(), email: invitation.email, role: 'PLATFORM_STAFF', admin_permissions: permissions };
    });
    if (!user) throw new BadRequestException('Este convite é inválido ou expirou.');
    return { data: await this.session(user) };
  }

  @Get('admin/staff')
  @UseGuards(AuthGuard)
  async listPlatformStaff(@Req() request: Request & { user: any }) {
    if (request.user.role !== 'ADMIN') throw new UnauthorizedException('Apenas o admin principal pode gerir a equipa da plataforma.');
    const rows = await this.db.rows<any>(
      "SELECT id, name, email, admin_permissions, created_at FROM users WHERE role = 'PLATFORM_STAFF' ORDER BY name",
    );
    return { data: rows.map(member => ({
      ...member,
      admin_permissions: typeof member.admin_permissions === 'string' ? JSON.parse(member.admin_permissions) : member.admin_permissions ?? [],
    })) };
  }

  @Patch('admin/staff/:id/permissions')
  @UseGuards(AuthGuard)
  async updatePlatformStaffPermissions(@Param('id') id: string, @Body() input: AdminStaffInvitationDto, @Req() request: Request & { user: any }) {
    if (request.user.role !== 'ADMIN') throw new UnauthorizedException('Apenas o admin principal pode gerir a equipa da plataforma.');
    if (!input.permissions.length) throw new BadRequestException('Seleciona pelo menos uma permissão para o membro.');
    const result = await this.db.execute(
      "UPDATE users SET admin_permissions = ? WHERE id = ? AND role = 'PLATFORM_STAFF'",
      [JSON.stringify([...new Set(input.permissions)]), Number(id)],
    );
    if (!result.affectedRows) throw new BadRequestException('Membro da equipa não encontrado.');
    return { data: { id: Number(id), admin_permissions: [...new Set(input.permissions)] } };
  }

  @Delete('admin/staff/:id')
  @UseGuards(AuthGuard)
  async removePlatformStaff(@Param('id') id: string, @Req() request: Request & { user: any }) {
    if (request.user.role !== 'ADMIN') throw new UnauthorizedException('Apenas o admin principal pode gerir a equipa da plataforma.');
    const result = await this.db.execute("DELETE FROM users WHERE id = ? AND role = 'PLATFORM_STAFF'", [Number(id)]);
    if (!result.affectedRows) throw new BadRequestException('Membro da equipa não encontrado.');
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

  private restaurantOwnerId(user: { id: number; role: string; company_owner_id?: number | null }) {
    if (user.role === 'OWNER') return Number(user.id);
    if (user.role === 'MANAGER' && user.company_owner_id) return Number(user.company_owner_id);
    throw new UnauthorizedException('Apenas o dono ou gerente pode gerir o restaurante.');
  }

  private async session(user: { id: number; name: string; email: string; role: string; admin_permissions?: string[] | string | null; company_owner_id?: number | null; can_view_dashboard?: boolean; can_manage_menus?: boolean; can_manage_orders?: boolean; can_view_reports?: boolean; company_name?: string | null; company_logo_url?: string | null; avatar_url?: string | null; offers_delivery?: boolean; accepts_cash?: boolean; accepts_postpaid?: boolean; payment_instructions?: string | null }) {
    const accessToken = await this.jwt.signAsync({ sub: user.id });
    const normalizedUser = { ...user };
    if (typeof user.admin_permissions === 'string') {
      try { normalizedUser.admin_permissions = JSON.parse(user.admin_permissions) } catch { normalizedUser.admin_permissions = [] }
    } else if (user.role === 'PLATFORM_STAFF' && !Array.isArray(user.admin_permissions)) normalizedUser.admin_permissions = [];
    if (user.can_view_dashboard !== undefined) normalizedUser.can_view_dashboard = Boolean(user.can_view_dashboard);
    if (user.can_manage_menus !== undefined) normalizedUser.can_manage_menus = Boolean(user.can_manage_menus);
    if (user.can_manage_orders !== undefined) normalizedUser.can_manage_orders = Boolean(user.can_manage_orders);
    if (user.can_view_reports !== undefined) normalizedUser.can_view_reports = Boolean(user.can_view_reports);
    if (user.accepts_cash !== undefined) normalizedUser.accepts_cash = Boolean(user.accepts_cash);
    if (user.accepts_postpaid !== undefined) normalizedUser.accepts_postpaid = Boolean(user.accepts_postpaid);
    return { user: normalizedUser, accessToken };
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
