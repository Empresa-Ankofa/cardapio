import { BadRequestException, ConflictException, Controller, ForbiddenException, Get, Param, ParseIntPipe, Patch, Post, Body, Req, Res, UseGuards } from '@nestjs/common';
import { IsBoolean, IsEmail, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import { AdminGuard, AuthGuard } from '../common/auth.guard.js';
import { generateInitialPassword } from '../common/initial-password.js';
import { DatabaseService } from '../database/database.service.js';
import { UploadsService } from '../uploads/uploads.service.js';
import { AuditLogService } from '../audit/audit-log.service.js';

type AdminRequest = Request & { user: { id: number; name?: string; email?: string; role: string } };
class PlanDto {
  @IsString() @MaxLength(100) name!: string;
  @IsString() @MaxLength(80) slug!: string;
  @IsString() @MaxLength(500) description!: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) price!: number;
  @IsString() @MaxLength(3) currency!: string;
  @IsOptional() @IsInt() @Min(1) max_menus?: number | null;
  @IsOptional() @IsBoolean() is_active?: boolean;
}
class PlanUpdateDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) name?: string;
  @IsOptional() @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/) @MaxLength(80) slug?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) price?: number;
  @IsOptional() @Matches(/^[A-Za-z]{3}$/) currency?: string;
  @IsOptional() @IsInt() @Min(1) max_menus?: number | null;
  @IsOptional() @IsBoolean() is_active?: boolean;
}
class DecisionDto {
  @IsIn(['APPROVED', 'REJECTED']) status!: 'APPROVED' | 'REJECTED';
  @ValidateIf((decision: DecisionDto) => decision.status === 'REJECTED' || Boolean(decision.admin_note?.trim())) @IsString() @MinLength(3) @MaxLength(1000) admin_note?: string;
}
class StatusDto { @IsIn(['ACTIVE', 'BLOCKED']) status!: 'ACTIVE' | 'BLOCKED'; }
class CreateOwnerDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsString() @MinLength(2) @MaxLength(160) company_name!: string;
  @IsEmail() @MaxLength(190) email!: string;
}

@Controller('admin')
@UseGuards(AuthGuard, AdminGuard)
export class AdminController {
  constructor(private readonly db: DatabaseService, private readonly uploads: UploadsService, private readonly audit: AuditLogService) {}

  @Get('dashboard')
  async dashboard() {
    const [data] = await this.db.rows(
      `SELECT (SELECT COUNT(*) FROM users) AS users,
       (SELECT COUNT(*) FROM menus) AS menus,
       (SELECT COUNT(*) FROM menus WHERE is_published = 1) AS published_menus,
       (SELECT COUNT(*) FROM upgrade_requests WHERE status = 'PENDING') AS pending_requests,
       (SELECT COUNT(*) FROM plans WHERE is_active = 1) AS active_plans`,
    );
    return { data };
  }

  @Get('users')
  async users() {
    return { data: await this.db.rows(
      `SELECT u.id, u.name, u.email, u.role, u.status, u.created_at, p.name AS plan,
       COUNT(DISTINCT m.id) AS menu_count FROM users u
       LEFT JOIN user_subscriptions s ON s.user_id = u.id AND s.status = 'ACTIVE'
       LEFT JOIN plans p ON p.id = s.plan_id LEFT JOIN menus m ON m.user_id = u.id
       GROUP BY u.id, p.name ORDER BY u.created_at DESC`,
    ) };
  }

  @Post('users')
  async createOwner(@Body() input: CreateOwnerDto) {
    const email = input.email.toLowerCase().trim();
    const name = input.name.trim();
    const companyName = input.company_name.trim();
    const initialPassword = generateInitialPassword();
    const passwordHash = await bcrypt.hash(initialPassword, 12);
    try {
      const id = await this.db.transaction(async (connection) => {
        const [plans] = await connection.execute<any[]>(
          "SELECT id FROM plans WHERE slug = 'free' AND is_active = 1 LIMIT 1",
        );
        if (!plans[0]) throw new BadRequestException('O plano Free não está configurado.');
        const [inserted] = await connection.execute<any>(
          "INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'OWNER')",
          [name, email, passwordHash],
        );
        const userId = inserted.insertId as number;
        await connection.execute('INSERT INTO user_subscriptions (user_id, plan_id) VALUES (?, ?)', [userId, plans[0].id]);
        await connection.execute('INSERT INTO company_profiles (user_id, company_name) VALUES (?, ?)', [userId, companyName]);
        return userId;
      });
      return { data: { id, name, email, company_name: companyName, role: 'OWNER', status: 'ACTIVE', initial_password: initialPassword } };
    } catch (error: any) {
      if (error?.code === 'ER_DUP_ENTRY') throw new ConflictException('Este email já está associado a uma conta.');
      throw error;
    }
  }

  @Patch('users/:id/status')
  async setUserStatus(@Param('id', ParseIntPipe) id: number, @Body() input: StatusDto, @Req() req: AdminRequest) {
    if (id === req.user.id && input.status === 'BLOCKED') throw new ForbiddenException('Não podes bloquear a tua própria conta.');
    await this.db.transaction(async (connection) => {
      const [activeAdmins] = await connection.execute<any[]>("SELECT id FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE' FOR UPDATE");
      const [users] = await connection.execute<any[]>('SELECT id, role, status FROM users WHERE id = ? FOR UPDATE', [id]);
      if (!users[0]) throw new BadRequestException('Utilizador não encontrado.');
      if (users[0].role === 'ADMIN' && users[0].status === 'ACTIVE' && input.status === 'BLOCKED') {
        if (activeAdmins.length <= 1) throw new ConflictException('Não podes bloquear o último administrador ativo.');
      }
      await connection.execute('UPDATE users SET status = ? WHERE id = ?', [input.status, id]);
    });
    return { data: { id, status: input.status } };
  }

  @Get('plans')
  async plans() {
    return { data: await this.db.rows(
      `SELECT p.*, COUNT(DISTINCT s.user_id) AS subscriptions FROM plans p
       LEFT JOIN user_subscriptions s ON s.plan_id = p.id AND s.status = 'ACTIVE'
       GROUP BY p.id ORDER BY p.price`,
    ) };
  }

  @Post('plans')
  async createPlan(@Body() input: PlanDto) {
    try {
      const result = await this.db.execute(
        'INSERT INTO plans (name, slug, description, price, currency, max_menus, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [input.name, input.slug, input.description, input.price, input.currency.toUpperCase(), input.max_menus ?? null, input.is_active ?? true],
      );
      return { data: { id: result.insertId } };
    } catch (error: any) {
      if (error?.code === 'ER_DUP_ENTRY') throw new ConflictException('Este slug já existe.');
      throw error;
    }
  }

  @Patch('plans/:id')
  async updatePlan(@Param('id', ParseIntPipe) id: number, @Body() input: PlanUpdateDto) {
    const fields = Object.entries(input).filter(([key, value]) => ['name', 'slug', 'description', 'price', 'currency', 'max_menus', 'is_active'].includes(key) && value !== undefined);
    if (!fields.length) throw new BadRequestException('Indica os campos a atualizar.');
    try {
      const sets = fields.map(([key]) => `\`${key}\` = ?`).join(', ');
      await this.db.execute(`UPDATE plans SET ${sets} WHERE id = ?`, [...fields.map(([key, value]) => key === 'currency' ? String(value).toUpperCase() : value), id]);
      return { data: { id } };
    } catch (error: any) {
      if (error?.code === 'ER_DUP_ENTRY') throw new ConflictException('Este slug já existe.');
      throw error;
    }
  }

  @Get('requests')
  async requests() {
    return { data: await this.db.rows(
      `SELECT r.id, r.user_id, u.name AS owner_name, u.email, r.current_plan_id, cp.name AS current_plan,
      r.requested_plan_id, rp.name AS requested_plan, COALESCE(r.amount, rp.price) AS price,
      COALESCE(r.currency, rp.currency) AS currency, r.payment_method_label,
      (r.proof_path IS NOT NULL) AS has_proof, r.status, r.message,
       r.admin_note, r.created_at FROM upgrade_requests r JOIN users u ON u.id = r.user_id
       JOIN plans cp ON cp.id = r.current_plan_id JOIN plans rp ON rp.id = r.requested_plan_id
       ORDER BY r.created_at DESC`,
    ) };
  }

  @Get('requests/:id/proof')
  async upgradeProof(@Param('id', ParseIntPipe) id: number, @Req() req: AdminRequest, @Res() response: Response) {
    const [request] = await this.db.rows<any>(
      'SELECT proof_path FROM upgrade_requests WHERE id = ? LIMIT 1', [id],
    );
    if (!request?.proof_path) throw new BadRequestException('Comprovativo não disponível para esta solicitação.');
    const buffer = await this.uploads.readOrderProof(String(request.proof_path));
    const extension = String(request.proof_path).split('.').pop();
    const type = extension === 'pdf' ? 'application/pdf' : extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp' : 'image/jpeg';
    this.audit.record({
      actorUserId: Number(req.user.id), actorName: req.user.name ?? null, actorEmail: req.user.email ?? null,
      actorRole: req.user.role, action: 'GET /admin/requests/:id/proof', method: 'GET', route: '/admin/requests/:id/proof',
      entityType: 'request', entityId: String(id), outcome: 'SUCCESS', httpStatus: 200,
      ipAddress: req.ip ?? null, userAgent: req.get('user-agent')?.slice(0, 512) ?? null, details: null, createdAt: new Date(),
    });
    response.setHeader('Content-Type', type);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Content-Disposition', `inline; filename="comprovativo-upgrade-${id}.${extension}"`);
    response.end(buffer);
  }

  @Patch('requests/:id')
  async decideRequest(@Param('id', ParseIntPipe) id: number, @Body() input: DecisionDto, @Req() req: AdminRequest) {
    if (input.status === 'REJECTED' && (input.admin_note?.trim().length ?? 0) < 3) {
      throw new BadRequestException('Indica o motivo da rejeição, com pelo menos 3 caracteres.');
    }
    await this.db.transaction(async (connection) => {
      const [requests] = await connection.execute<any[]>(
        'SELECT * FROM upgrade_requests WHERE id = ? FOR UPDATE', [id],
      );
      const request = requests[0];
      if (!request) throw new BadRequestException('Solicitação não encontrada.');
      if (request.user_id === req.user.id) throw new ForbiddenException('Não podes aprovar a tua própria solicitação.');
      if (request.status !== 'PENDING') throw new ConflictException('Esta solicitação já foi resolvida.');
      if (input.status === 'APPROVED') {
        const [owners] = await connection.execute<any[]>('SELECT role, status FROM users WHERE id = ? FOR UPDATE', [request.user_id]);
        if (!owners[0] || owners[0].role !== 'OWNER' || owners[0].status !== 'ACTIVE') {
          throw new ConflictException('O proprietário não está elegível para ativação.');
        }
        const [subscriptions] = await connection.execute<any[]>(
          "SELECT plan_id FROM user_subscriptions WHERE user_id = ? AND status = 'ACTIVE' FOR UPDATE", [request.user_id],
        );
        if (!subscriptions[0] || Number(subscriptions[0].plan_id) !== Number(request.current_plan_id)) {
          throw new ConflictException('A subscrição mudou desde a criação do pedido.');
        }
        const [plans] = await connection.execute<any[]>('SELECT id FROM plans WHERE id = ? AND is_active = 1', [request.requested_plan_id]);
        if (!plans[0]) throw new ConflictException('O plano solicitado está inativo e não pode ser aprovado.');
        const [updated] = await connection.execute<any>(
          `UPDATE user_subscriptions SET plan_id = ?, status = 'ACTIVE', started_at = NOW(), expires_at = NULL
           WHERE user_id = ?`, [request.requested_plan_id, request.user_id],
        );
        if (!updated.affectedRows) throw new ConflictException('A subscrição do proprietário não foi encontrada.');
      }
      await connection.execute(
        'UPDATE upgrade_requests SET status = ?, admin_note = ?, resolved_at = NOW(), resolved_by = ? WHERE id = ?',
        [input.status, input.admin_note?.trim() || null, req.user.id, id],
      );
    });
    return { data: { id, status: input.status } };
  }
}
