import { BadRequestException, ConflictException, Controller, ForbiddenException, Get, Post, Patch, Param, ParseIntPipe, Body, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';
import { ConfigService } from '@nestjs/config';
import type { Express, Request, Response } from 'express';
import { AuthGuard } from '../common/auth.guard.js';
import { DatabaseService } from '../database/database.service.js';
import { UploadsService } from '../uploads/uploads.service.js';
import { AuditLogService } from '../audit/audit-log.service.js';

type UserRequest = Request & { user: { id: number; name?: string; email?: string; role: string; company_owner_id?: number | null; can_view_dashboard?: boolean } };
class RequestDto {
  @Type(() => Number) @IsInt() @Min(1) plan_id!: number;
  @Type(() => Number) @IsInt() @Min(1) payment_method_id!: number;
  @IsOptional() @IsString() @MaxLength(1000) message?: string;
}
const upgradeProofUpload = FileInterceptor('proof', {
  storage: memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_request, file, callback) => {
    const accepted = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype);
    callback(accepted ? null : new BadRequestException('Anexa um PDF, PNG, JPEG ou WebP.'), accepted);
  },
});

@Controller()
export class PlansController {
  constructor(private readonly db: DatabaseService, private readonly config: ConfigService, private readonly uploads: UploadsService, private readonly audit: AuditLogService) {}

  @Get('plans')
  async plans() { return { data: await this.db.rows('SELECT id, name, slug, description, price, currency, max_menus FROM plans WHERE is_active = 1 ORDER BY price') }; }

  @Get('public/contact')
  contact() {
    return { data: {
      whatsapp: this.config.get<string>('PLATFORM_WHATSAPP_NUMBER')?.trim() || null,
      email: this.config.get<string>('PLATFORM_CONTACT_EMAIL')?.trim() || null,
    } };
  }

  @Get('public/payment-methods')
  async publicPaymentMethods() {
    return { data: await this.db.rows(
      'SELECT id, method_type, label, value, account_holder, sort_order FROM platform_payment_methods ORDER BY sort_order, id',
    ) };
  }

  @Get('subscription')
  @UseGuards(AuthGuard)
  async subscription(@Req() req: UserRequest) {
    const ownerId = req.user.role === 'OWNER'
      ? Number(req.user.id)
      : req.user.role === 'MANAGER' && req.user.company_owner_id
        ? Number(req.user.company_owner_id)
      : req.user.role === 'STAFF' && req.user.can_view_dashboard && req.user.company_owner_id
        ? Number(req.user.company_owner_id)
        : null;
    if (!ownerId) throw new ForbiddenException('Não tens permissão para consultar esta subscrição.');
    const [data] = await this.db.rows(
      `SELECT s.status, s.started_at, s.expires_at, p.id AS plan_id, p.name, p.slug, p.price, p.currency, p.max_menus,
       (SELECT COUNT(*) FROM menus WHERE user_id = s.user_id) AS menus_used
       FROM user_subscriptions s JOIN plans p ON p.id = s.plan_id
      WHERE s.user_id = ? AND s.status = 'ACTIVE' AND (s.expires_at IS NULL OR s.expires_at > NOW())`, [ownerId],
    );
    return { data };
  }

  @Get('requests')
  @UseGuards(AuthGuard)
  async requests(@Req() req: UserRequest) {
    return { data: await this.db.rows(
      `SELECT r.id, r.status, r.message, r.admin_note, r.payment_method_label,
       COALESCE(r.amount, rp.price) AS price, COALESCE(r.currency, rp.currency) AS currency,
       (r.proof_path IS NOT NULL) AS has_proof, r.created_at, r.resolved_at,
       cp.name AS current_plan, rp.name AS requested_plan
       FROM upgrade_requests r JOIN plans cp ON cp.id = r.current_plan_id
       JOIN plans rp ON rp.id = r.requested_plan_id WHERE r.user_id = ? ORDER BY r.created_at DESC`, [req.user.id],
    ) };
  }

  @Post('requests')
  @UseGuards(AuthGuard)
  @UseInterceptors(upgradeProofUpload)
  async requestUpgrade(@Body() input: RequestDto, @UploadedFile() proof: Express.Multer.File, @Req() req: UserRequest) {
    if (req.user.role !== 'OWNER') throw new ForbiddenException('Apenas o dono pode solicitar uma alteração de plano.');
    if (!proof) throw new BadRequestException('Anexa o comprovativo de pagamento.');
    const [paymentMethod] = await this.db.rows<any>(
      'SELECT id, label FROM platform_payment_methods WHERE id = ? LIMIT 1', [input.payment_method_id],
    );
    if (!paymentMethod) throw new BadRequestException('Seleciona um método de pagamento disponível.');
    const proofPath = await this.uploads.saveUpgradeProof(req.user.id, proof);
    try {
      const id = await this.db.transaction(async (connection) => {
        await connection.execute('SELECT id FROM users WHERE id = ? FOR UPDATE', [req.user.id]);
        const [subscriptions] = await connection.execute<any[]>(
          `SELECT plan_id FROM user_subscriptions WHERE user_id = ? AND status = 'ACTIVE'
           AND (expires_at IS NULL OR expires_at > NOW()) FOR UPDATE`, [req.user.id],
        );
        if (!subscriptions[0]) throw new BadRequestException('Não existe uma subscrição ativa.');
        const currentPlanId = Number(subscriptions[0].plan_id);
        if (currentPlanId === input.plan_id) throw new ConflictException('Este já é o teu plano atual.');
        const [plans] = await connection.execute<any[]>('SELECT id, price, currency FROM plans WHERE id = ? AND is_active = 1', [input.plan_id]);
        if (!plans[0]) throw new BadRequestException('O plano selecionado não está disponível.');
        const [pending] = await connection.execute<any[]>(
          "SELECT id FROM upgrade_requests WHERE user_id = ? AND requested_plan_id = ? AND status = 'PENDING' LIMIT 1",
          [req.user.id, input.plan_id],
        );
        if (pending[0]) throw new ConflictException('Já existe uma solicitação pendente para este plano.');
        const [result] = await connection.execute<any>(
          `INSERT INTO upgrade_requests (user_id, current_plan_id, requested_plan_id, payment_method_id,
           payment_method_label, amount, currency, proof_path, message) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [req.user.id, currentPlanId, input.plan_id, paymentMethod.id, paymentMethod.label,
            plans[0].price, plans[0].currency, proofPath, input.message ?? null],
        );
        return result.insertId as number;
      });
      return { data: { id, status: 'PENDING' } };
    } catch (error: any) {
      await this.uploads.removeOrderProof(proofPath);
      if (error?.code === 'ER_DUP_ENTRY') throw new ConflictException('Já existe uma solicitação pendente para este plano.');
      throw error;
    }
  }

  @Get('requests/:id/proof')
  @UseGuards(AuthGuard)
  async requestProof(@Param('id', ParseIntPipe) id: number, @Req() req: UserRequest, @Res() response: Response) {
    if (req.user.role !== 'OWNER') throw new ForbiddenException('Apenas o dono pode consultar os seus comprovativos.');
    const [request] = await this.db.rows<any>(
      'SELECT proof_path FROM upgrade_requests WHERE id = ? AND user_id = ? LIMIT 1', [id, req.user.id],
    );
    if (!request?.proof_path) throw new BadRequestException('Comprovativo não disponível para esta solicitação.');
    const buffer = await this.uploads.readOrderProof(String(request.proof_path));
    const extension = String(request.proof_path).split('.').pop();
    const type = extension === 'pdf' ? 'application/pdf' : extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp' : 'image/jpeg';
    this.audit.record({
      actorUserId: Number(req.user.id), actorName: req.user.name ?? null, actorEmail: req.user.email ?? null,
      actorRole: req.user.role, action: 'GET /requests/:id/proof', method: 'GET', route: '/requests/:id/proof',
      entityType: 'request', entityId: String(id), outcome: 'SUCCESS', httpStatus: 200,
      ipAddress: req.ip ?? null, userAgent: req.get('user-agent')?.slice(0, 512) ?? null,
      details: null, createdAt: new Date(),
    });
    response.setHeader('Content-Type', type);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Content-Disposition', `inline; filename="comprovativo-upgrade-${id}.${extension}"`);
    response.end(buffer);
  }

  @Patch('requests/:id/cancel')
  @UseGuards(AuthGuard)
  async cancel(@Param('id', ParseIntPipe) id: number, @Req() req: UserRequest) {
    const result = await this.db.execute(
      "UPDATE upgrade_requests SET status = 'CANCELLED', resolved_at = NOW() WHERE id = ? AND user_id = ? AND status = 'PENDING'",
      [id, req.user.id],
    );
    if (!result.affectedRows) throw new BadRequestException('A solicitação não está pendente ou não existe.');
    return { data: { id, status: 'CANCELLED' } };
  }
}
