import { BadRequestException, Body, CanActivate, ConflictException, Controller, ExecutionContext, Get, HttpException, HttpStatus, Param, ParseIntPipe, Patch, Post, Query, Req, Res, UnauthorizedException, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';
import { createHash, randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import type { Express } from 'express';
import { AuthGuard } from '../common/auth.guard.js';
import { DatabaseService } from '../database/database.service.js';
import { UploadsService } from '../uploads/uploads.service.js';
import { AuditLogService } from '../audit/audit-log.service.js';

const proofUpload = FileInterceptor('proof', {
  storage: memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_request, file, callback) => {
    const accepted = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype);
    callback(accepted ? null : new BadRequestException('Anexa um PDF, PNG, JPEG ou WebP.'), accepted);
  },
});

class CreateOrderDto {
  @IsString() @MinLength(2) @MaxLength(120) customer_name!: string;
  @IsString() @MinLength(5) @MaxLength(40) customer_phone!: string;
  @IsString() @IsIn(['PICKUP', 'DELIVERY', 'DINE_IN']) fulfillment!: string;
  @IsString() @IsIn(['TRANSFER', 'CASH', 'POSTPAID']) payment_type!: 'TRANSFER' | 'CASH' | 'POSTPAID';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) payment_method_id?: number;
  @IsOptional() @IsString() @MaxLength(500) delivery_address?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(30) table_reference?: string;
  @IsString() items!: string;
}

class MarkPaymentDto {
  @IsString() @IsIn(['CASH', 'CARD', 'TRANSFER', 'OTHER']) method!: 'CASH' | 'CARD' | 'TRANSFER' | 'OTHER';
}

class UpdateOrderDto {
  @IsString() @IsIn(['APPROVED', 'REJECTED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED']) status!: string;
  @IsOptional() @IsString() @MaxLength(500) rejection_reason?: string;
}

type UserRequest = Request & { user: { id: number; name?: string; email?: string; role: string; company_owner_id?: number | null; can_manage_orders?: boolean } };
type RequestedItem = { id: number; quantity: number };
const codeAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const orderAttempts = new Map<string, { count: number; since: number }>();

class PublicOrderRateLimitGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    const key = request.ip ?? request.socket.remoteAddress ?? 'unknown';
    const now = Date.now();
    const current = orderAttempts.get(key);
    if (current && now - current.since < 15 * 60_000 && current.count >= 10) {
      throw new HttpException('Atingiste o limite de pedidos enviados. Tenta novamente mais tarde.', HttpStatus.TOO_MANY_REQUESTS);
    }
    if (!current || now - current.since >= 15 * 60_000) orderAttempts.set(key, { count: 1, since: now });
    else current.count += 1;
    return true;
  }
}

@Controller()
export class OrdersController {
  constructor(private readonly db: DatabaseService, private readonly uploads: UploadsService, private readonly audit: AuditLogService) {}

  @Post('public/menus/:slug/orders')
  @UseGuards(PublicOrderRateLimitGuard)
  @UseInterceptors(proofUpload)
  async createPublicOrder(
    @Param('slug') slug: string,
    @Body() input: CreateOrderDto,
    @UploadedFile() proof: Express.Multer.File,
  ) {
    const isTransfer = input.payment_type === 'TRANSFER';
    const isPostpaid = input.payment_type === 'POSTPAID';
    const isDineIn = input.fulfillment === 'DINE_IN';
    if (isTransfer && (!proof || !input.payment_method_id)) throw new BadRequestException('Escolhe o método de transferência e anexa o comprovativo.');
    if (!isTransfer && proof) throw new BadRequestException('Não anexes comprovativo para pagamento em dinheiro.');
    if (isDineIn !== isPostpaid) throw new BadRequestException('Pedidos no restaurante usam pagamento pós-pago; os outros pedidos usam transferência ou dinheiro na entrega/levantamento.');
    if (isDineIn && !input.table_reference?.trim()) throw new BadRequestException('Indica a mesa.');
    if (!isDineIn && input.table_reference?.trim()) throw new BadRequestException('A mesa só deve ser indicada para consumo no restaurante.');
    let requestedItems: RequestedItem[];
    try { requestedItems = JSON.parse(input.items); } catch { throw new BadRequestException('A lista de produtos é inválida.'); }
    if (!Array.isArray(requestedItems) || requestedItems.length < 1 || requestedItems.length > 30) {
      throw new BadRequestException('O pedido deve ter entre 1 e 30 produtos.');
    }
    const quantities = new Map<number, number>();
    for (const item of requestedItems) {
      if (!Number.isSafeInteger(item?.id) || item.id < 1 || !Number.isSafeInteger(item?.quantity) || item.quantity < 1 || item.quantity > 20) {
        throw new BadRequestException('Um dos produtos ou quantidades é inválido.');
      }
      quantities.set(item.id, (quantities.get(item.id) ?? 0) + item.quantity);
    }
    if ([...quantities.values()].some(quantity => quantity > 20)) throw new BadRequestException('A quantidade máxima por produto é 20.');
    const ownerId = Number((await this.db.rows<any>(
      `SELECT m.user_id FROM menus m JOIN users u ON u.id = m.user_id
       WHERE m.slug = ? AND m.is_published = 1 AND u.status = 'ACTIVE' LIMIT 1`, [slug],
    ))[0]?.user_id);
    if (!ownerId) throw new BadRequestException('Este menu não está disponível para pedidos.');
    const proofPath = isTransfer ? await this.uploads.saveOrderProof(ownerId, proof!) : null;
    const trackingToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(trackingToken).digest('hex');
    try {
      let order: { id: number; code: string } | null = null;
      for (let attempt = 0; attempt < 10 && !order; attempt += 1) {
        try {
          order = await this.db.transaction(async (connection) => {
            const [menus] = await connection.execute<any[]>(
              `SELECT m.id, m.name, m.user_id, cp.company_name, cp.offers_delivery, cp.accepts_cash, cp.accepts_postpaid, p.currency
               FROM menus m JOIN users u ON u.id = m.user_id
               LEFT JOIN company_profiles cp ON cp.user_id = u.id
               LEFT JOIN user_subscriptions s ON s.user_id = u.id AND s.status = 'ACTIVE'
               LEFT JOIN plans p ON p.id = s.plan_id
               WHERE m.slug = ? AND m.is_published = 1 AND u.status = 'ACTIVE' FOR UPDATE`, [slug],
            );
            const menu = menus[0];
            if (!menu || Number(menu.user_id) !== ownerId) throw new BadRequestException('Este menu já não está disponível.');
            if (input.fulfillment === 'DELIVERY' && !menu.offers_delivery) throw new BadRequestException('Este restaurante não disponibiliza entrega.');
            if (input.fulfillment === 'DELIVERY' && !input.delivery_address?.trim()) throw new BadRequestException('Indica a morada para entrega.');
            if (isDineIn && !menu.accepts_postpaid) throw new BadRequestException('Este restaurante não aceita pedidos pós-pagos.');
            let paymentMethodId: number | null = null;
            let paymentMethodLabel: string;
            if (isTransfer) {
              const [paymentMethods] = await connection.execute<any[]>(
                'SELECT id, label FROM company_payment_methods WHERE id = ? AND company_owner_id = ? LIMIT 1 FOR UPDATE',
                [input.payment_method_id!, ownerId],
              );
              const paymentMethod = paymentMethods[0];
              if (!paymentMethod) throw new BadRequestException('Seleciona um método de transferência disponível neste restaurante.');
              paymentMethodId = Number(paymentMethod.id);
              paymentMethodLabel = String(paymentMethod.label);
            } else {
              if (!isPostpaid && !menu.accepts_cash) throw new BadRequestException('Este restaurante não aceita pagamento em dinheiro.');
              paymentMethodLabel = isPostpaid ? 'Pós-pago no restaurante'
                : input.fulfillment === 'DELIVERY' ? 'Dinheiro na entrega' : 'Dinheiro no levantamento';
            }

            const ids = [...quantities.keys()];
            const [items] = await connection.execute<any[]>(
              `SELECT id, name, price FROM menu_items WHERE menu_id = ? AND is_available = 1 AND id IN (${ids.map(() => '?').join(',')}) FOR UPDATE`,
              [menu.id, ...ids],
            );
            if (items.length !== ids.length) throw new BadRequestException('Um ou mais produtos já não estão disponíveis. Atualiza o menu e tenta novamente.');
            const snapshots = items.map(item => {
              const quantity = quantities.get(Number(item.id))!;
              const unitCents = Math.round(Number(item.price) * 100);
              return { name: String(item.name), quantity, unitCents, lineCents: unitCents * quantity };
            });
            const totalCents = snapshots.reduce((sum, item) => sum + item.lineCents, 0);
            const code = this.createOrderCode();
            const [created] = await connection.execute<any>(
              `INSERT INTO orders (menu_id, menu_name, company_owner_id, order_code, tracking_token_hash,
               customer_name, customer_phone, fulfillment, delivery_address, table_reference, total, currency,
               payment_type, payment_method_id, payment_method_label, proof_path)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [menu.id, menu.name, ownerId, code, tokenHash, input.customer_name.trim(), input.customer_phone.trim(),
                input.fulfillment, input.fulfillment === 'DELIVERY' ? input.delivery_address!.trim() : null,
                isDineIn ? input.table_reference!.trim() : null, (totalCents / 100).toFixed(2), menu.currency ?? 'AOA', input.payment_type, paymentMethodId, paymentMethodLabel, proofPath],
            );
            for (const item of snapshots) {
              await connection.execute(
                'INSERT INTO order_items (order_id, item_name, unit_price, quantity, line_total) VALUES (?, ?, ?, ?, ?)',
                [created.insertId, item.name, (item.unitCents / 100).toFixed(2), item.quantity, (item.lineCents / 100).toFixed(2)],
              );
            }
            return { id: Number(created.insertId), code };
          });
        } catch (error) {
          const databaseError = error as { code?: string; message?: string; sqlMessage?: string };
          const duplicateOrderCode = databaseError.code === 'ER_DUP_ENTRY'
            && (databaseError.sqlMessage ?? databaseError.message ?? '').includes('uq_orders_code');
          if (!duplicateOrderCode || attempt === 9) throw error;
        }
      }
      if (!order) throw new Error('Não foi possível gerar uma referência para o pedido.');
      return { data: { code: order.code, tracking_token: trackingToken } };
    } catch (error) {
      if (proofPath) await this.uploads.removeOrderProof(proofPath);
      throw error;
    }
  }

  @Get('public/orders/:token')
  async trackPublicOrder(@Param('token') token: string) {
    if (!/^[a-f0-9]{64}$/i.test(token)) throw new BadRequestException('Link de acompanhamento inválido.');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const [order] = await this.db.rows(
      `SELECT o.order_code, o.menu_name, o.fulfillment, o.table_reference, o.payment_type, o.payment_status,
       o.paid_method, o.paid_at, o.total, o.currency, o.payment_method_label, o.status,
       o.rejection_reason, o.created_at, o.updated_at, cp.company_name
       FROM orders o LEFT JOIN company_profiles cp ON cp.user_id = o.company_owner_id
       WHERE o.tracking_token_hash = ? LIMIT 1`, [tokenHash],
    );
    if (!order) throw new BadRequestException('Pedido não encontrado. Confirma o link recebido.');
    const items = await this.db.rows(
      'SELECT item_name, unit_price, quantity, line_total FROM order_items WHERE order_id = (SELECT id FROM orders WHERE tracking_token_hash = ?) ORDER BY id',
      [tokenHash],
    );
    return { data: { ...order, items } };
  }

  @Get('orders')
  @UseGuards(AuthGuard)
  async listOrders(
    @Req() request: UserRequest,
    @Query('status') status?: string,
    @Query('payment_status') paymentStatus?: string,
  ) {
    console.log('🔍 [GET /orders] Iniciando requisição');
    console.log('📝 Query params:', { status, paymentStatus });
    console.log('👤 User:', { id: request.user.id, role: request.user.role });
    
    try {
      const ownerId = this.requireOrderAccess(request);
      console.log('✅ Owner ID validado:', ownerId);
      
      const allowed = ['PENDING', 'APPROVED', 'REJECTED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED'];
      if (status && !allowed.includes(status)) throw new BadRequestException('Filtro de estado inválido.');
      if (paymentStatus && !['UNPAID', 'PAID'].includes(paymentStatus)) throw new BadRequestException('Filtro de pagamento inválido.');
      
      const conditions = ['orders.company_owner_id = ?'];
      const values: (number | string)[] = [ownerId];
      if (status) { conditions.push('orders.status = ?'); values.push(status); }
      if (paymentStatus) { conditions.push('orders.payment_status = ?'); values.push(paymentStatus); }
      
      console.log('🔨 SQL Conditions:', conditions);
      console.log('📊 SQL Values:', values);
      
      const query = `SELECT orders.id, orders.order_code, orders.menu_name, orders.customer_name, orders.customer_phone,
        orders.fulfillment, orders.delivery_address, orders.table_reference, orders.payment_type,
        orders.payment_status, orders.paid_method, orders.paid_at, orders.payment_method_label,
        paid_user.name AS paid_by_name,
        orders.total, orders.currency, orders.status, orders.rejection_reason, orders.created_at, orders.updated_at,
        (orders.proof_path IS NOT NULL) AS has_proof,
        (SELECT GROUP_CONCAT(CONCAT(oi.quantity, ' x ', oi.item_name) ORDER BY oi.id SEPARATOR ', ')
         FROM order_items oi WHERE oi.order_id = orders.id) AS items_summary
        FROM orders LEFT JOIN users paid_user ON paid_user.id = orders.paid_by
        WHERE ${conditions.join(' AND ')} ORDER BY orders.created_at DESC LIMIT 200`;
      
      console.log('🚀 Executando query SQL...');
      
      const data = await this.db.rows(query, values);
      
      console.log('✅ Query executada com sucesso!');
      console.log('📦 Registos obtidos:', data.length);
      
      return { data };
    } catch (error) {
      console.error('❌ ERRO em GET /orders:', error);
      console.error('📌 Stack trace:', (error as Error).stack);
      
      if (error instanceof BadRequestException || error instanceof UnauthorizedException) {
        console.error('⚠️ BadRequestException/UnauthorizedException lançada:', (error as Error).message);
        throw error;
      }
      
      console.error('🔥 Erro inesperado:', {
        message: (error as Error).message,
        name: (error as Error).name,
        code: (error as any)?.code,
        errno: (error as any)?.errno,
        sqlState: (error as any)?.sqlState,
        sqlMessage: (error as any)?.sqlMessage,
      });
      
      throw new HttpException(
        `Erro interno: ${(error as Error).message}`,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get('orders/:id/proof')
  @UseGuards(AuthGuard)
  async getProof(@Param('id', ParseIntPipe) id: number, @Req() request: UserRequest, @Res() response: Response) {
    const ownerId = this.requireOrderAccess(request);
    const [order] = await this.db.rows(
      'SELECT proof_path FROM orders WHERE id = ? AND company_owner_id = ? LIMIT 1', [id, ownerId],
    );
    if (!order) throw new BadRequestException('Pedido não encontrado.');
    if (!order.proof_path) throw new BadRequestException('Este pedido não tem comprovativo de transferência.');
    const buffer = await this.uploads.readOrderProof(String(order.proof_path));
    const extension = String(order.proof_path).split('.').pop();
    const type = extension === 'pdf' ? 'application/pdf' : extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp' : 'image/jpeg';
    this.audit.record({
      actorUserId: Number(request.user.id), actorName: request.user.name ?? null,
      actorEmail: request.user.email ?? null, actorRole: request.user.role,
      action: 'GET /orders/:id/proof', method: 'GET', route: '/orders/:id/proof',
      entityType: 'order', entityId: String(id), outcome: 'SUCCESS', httpStatus: 200,
      ipAddress: request.ip ?? null, userAgent: request.get('user-agent')?.slice(0, 512) ?? null,
      details: null, createdAt: new Date(),
    });
    response.setHeader('Content-Type', type);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Content-Disposition', `inline; filename="comprovativo-${id}.${extension}"`);
    response.end(buffer);
  }

  @Patch('orders/:id/status')
  @UseGuards(AuthGuard)
  async updateStatus(@Param('id', ParseIntPipe) id: number, @Body() input: UpdateOrderDto, @Req() request: UserRequest) {
    const ownerId = this.requireOrderAccess(request);
    if (input.status === 'REJECTED' && !input.rejection_reason?.trim()) {
      throw new BadRequestException('Indica o motivo da rejeição para informar o cliente.');
    }
    const transitions: Record<string, string[]> = {
      PENDING: ['APPROVED', 'REJECTED'], APPROVED: ['PREPARING', 'CANCELLED'],
      PREPARING: ['READY'], READY: ['COMPLETED'],
    };
    await this.db.transaction(async (connection) => {
      const [rows] = await connection.execute<any[]>(
        'SELECT id, status, payment_type FROM orders WHERE id = ? AND company_owner_id = ? FOR UPDATE', [id, ownerId],
      );
      const order = rows[0];
      if (!order) throw new BadRequestException('Pedido não encontrado.');
      if (!transitions[order.status]?.includes(input.status)) throw new BadRequestException('Esta alteração de estado não é permitida.');
      if (input.status === 'APPROVED' && order.payment_type === 'TRANSFER') {
        await connection.execute(
          `UPDATE orders SET status = ?, rejection_reason = NULL, reviewed_by = ?,
           payment_status = 'PAID', paid_method = 'TRANSFER', paid_by = ?, paid_at = NOW() WHERE id = ?`,
          [input.status, request.user.id, request.user.id, id],
        );
      } else {
        await connection.execute(
          `UPDATE orders SET status = ?, rejection_reason = ?, reviewed_by = ? WHERE id = ?`,
          [input.status, input.status === 'REJECTED' ? input.rejection_reason!.trim() : null, request.user.id, id],
        );
      }
    });
    return { data: { message: 'Estado do pedido atualizado.' } };
  }

  @Patch('orders/:id/payment')
  @UseGuards(AuthGuard)
  async markPaymentReceived(@Param('id', ParseIntPipe) id: number, @Body() input: MarkPaymentDto, @Req() request: UserRequest) {
    const ownerId = this.requireOrderAccess(request);
    await this.db.transaction(async (connection) => {
      const [rows] = await connection.execute<any[]>(
        'SELECT id, status, payment_status FROM orders WHERE id = ? AND company_owner_id = ? FOR UPDATE', [id, ownerId],
      );
      const order = rows[0];
      if (!order) throw new BadRequestException('Pedido não encontrado.');
      if (['PENDING', 'REJECTED', 'CANCELLED'].includes(String(order.status))) {
        throw new BadRequestException('Confirma o pedido antes de registar o pagamento.');
      }
      if (order.payment_status === 'PAID') throw new ConflictException('Este pedido já está marcado como pago.');
      await connection.execute(
        `UPDATE orders SET payment_status = 'PAID', paid_method = ?, paid_by = ?, paid_at = NOW() WHERE id = ?`,
        [input.method, request.user.id, id],
      );
    });
    return { data: { message: 'Pagamento registado.' } };
  }

  private requireOrderAccess(request: UserRequest) {
    if (request.user.role === 'OWNER') return Number(request.user.id);
    if (request.user.role === 'MANAGER' && request.user.company_owner_id) return Number(request.user.company_owner_id);
    if (request.user.role === 'STAFF' && request.user.company_owner_id && request.user.can_manage_orders) return Number(request.user.company_owner_id);
    throw new UnauthorizedException('Acesso reservado ao dono e à equipa do restaurante.');
  }

  private createOrderCode() {
    const bytes = randomBytes(4);
    return [...bytes].map(byte => codeAlphabet[byte & 31]).join('');
  }
}