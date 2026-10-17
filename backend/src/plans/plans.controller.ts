import { BadRequestException, ConflictException, Controller, Get, Post, Patch, Param, ParseIntPipe, Body, Req, UseGuards } from '@nestjs/common';
import { IsInt, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { AuthGuard } from '../common/auth.guard.js';
import { DatabaseService } from '../database/database.service.js';

type UserRequest = Request & { user: { id: number } };
class RequestDto {
  @IsInt() plan_id!: number;
  @IsOptional() @IsString() @MaxLength(1000) message?: string;
}

@Controller()
export class PlansController {
  constructor(private readonly db: DatabaseService, private readonly config: ConfigService) {}

  @Get('plans')
  async plans() { return { data: await this.db.rows('SELECT id, name, slug, description, price, currency, max_menus FROM plans WHERE is_active = 1 ORDER BY price') }; }

  @Get('public/contact')
  contact() {
    return { data: {
      whatsapp: this.config.get<string>('PLATFORM_WHATSAPP_NUMBER')?.trim() || null,
      email: this.config.get<string>('PLATFORM_CONTACT_EMAIL')?.trim() || null,
    } };
  }

  @Get('subscription')
  @UseGuards(AuthGuard)
  async subscription(@Req() req: UserRequest) {
    const [data] = await this.db.rows(
      `SELECT s.status, s.started_at, s.expires_at, p.id AS plan_id, p.name, p.slug, p.price, p.currency, p.max_menus,
       (SELECT COUNT(*) FROM menus WHERE user_id = s.user_id) AS menus_used
       FROM user_subscriptions s JOIN plans p ON p.id = s.plan_id
       WHERE s.user_id = ? AND s.status = 'ACTIVE' AND (s.expires_at IS NULL OR s.expires_at > NOW())`, [req.user.id],
    );
    return { data };
  }

  @Get('requests')
  @UseGuards(AuthGuard)
  async requests(@Req() req: UserRequest) {
    return { data: await this.db.rows(
      `SELECT r.id, r.status, r.message, r.admin_note, r.created_at, r.resolved_at,
       cp.name AS current_plan, rp.name AS requested_plan, rp.price, rp.currency
       FROM upgrade_requests r JOIN plans cp ON cp.id = r.current_plan_id
       JOIN plans rp ON rp.id = r.requested_plan_id WHERE r.user_id = ? ORDER BY r.created_at DESC`, [req.user.id],
    ) };
  }

  @Post('requests')
  @UseGuards(AuthGuard)
  async requestUpgrade(@Body() input: RequestDto, @Req() req: UserRequest) {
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
        const [plans] = await connection.execute<any[]>('SELECT id FROM plans WHERE id = ? AND is_active = 1', [input.plan_id]);
        if (!plans[0]) throw new BadRequestException('O plano selecionado não está disponível.');
        const [pending] = await connection.execute<any[]>(
          "SELECT id FROM upgrade_requests WHERE user_id = ? AND requested_plan_id = ? AND status = 'PENDING' LIMIT 1",
          [req.user.id, input.plan_id],
        );
        if (pending[0]) throw new ConflictException('Já existe uma solicitação pendente para este plano.');
        const [result] = await connection.execute<any>(
          "INSERT INTO upgrade_requests (user_id, current_plan_id, requested_plan_id, message) VALUES (?, ?, ?, ?)",
          [req.user.id, currentPlanId, input.plan_id, input.message ?? null],
        );
        return result.insertId as number;
      });
      return { data: { id, status: 'PENDING' } };
    } catch (error: any) {
      if (error?.code === 'ER_DUP_ENTRY') throw new ConflictException('Já existe uma solicitação pendente para este plano.');
      throw error;
    }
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
