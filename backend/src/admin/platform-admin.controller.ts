import { BadRequestException, Body, Controller, Get, Query, UseGuards, Patch } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, MaxLength, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { AdminGuard, AuthGuard } from '../common/auth.guard.js';
import { DatabaseService } from '../database/database.service.js';

class PlatformPaymentMethodDto {
  @IsString() @IsIn(['IBAN', 'EXPRESS', 'OTHER']) method_type!: 'IBAN' | 'EXPRESS' | 'OTHER';
  @IsString() @MinLength(2) @MaxLength(120) label!: string;
  @IsString() @MinLength(2) @MaxLength(500) value!: string;
  @ValidateIf((method: PlatformPaymentMethodDto) => method.method_type === 'IBAN') @IsString() @MinLength(2) @MaxLength(120) account_holder?: string;
}
class PlatformPaymentMethodsDto {
  @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => PlatformPaymentMethodDto) payment_methods!: PlatformPaymentMethodDto[];
}

@Controller('admin')
@UseGuards(AuthGuard, AdminGuard)
export class PlatformAdminController {
  constructor(private readonly db: DatabaseService) {}

  @Get('payment-methods')
  async paymentMethods() {
    return { data: await this.db.rows(
      'SELECT id, method_type, label, value, account_holder, sort_order FROM platform_payment_methods ORDER BY sort_order, id',
    ) };
  }

  @Patch('payment-methods')
  async replacePaymentMethods(@Body() input: PlatformPaymentMethodsDto) {
    const methods = input.payment_methods.map(method => ({
      type: method.method_type, label: method.label.trim(), value: method.value.trim(),
      holder: method.method_type === 'IBAN' ? method.account_holder?.trim() ?? null : null,
    }));
    if (methods.some(method => !method.label || !method.value || (method.type === 'IBAN' && !method.holder))) {
      throw new BadRequestException('Preenche o nome, os dados e o titular de cada IBAN.');
    }
    await this.db.transaction(async connection => {
      await connection.execute('DELETE FROM platform_payment_methods');
      for (const [index, method] of methods.entries()) {
        await connection.execute(
          `INSERT INTO platform_payment_methods (method_type, label, value, account_holder, sort_order)
           VALUES (?, ?, ?, ?, ?)`, [method.type, method.label, method.value, method.holder, index],
        );
      }
    });
    return { data: { message: 'Métodos de pagamento da plataforma atualizados.' } };
  }

  @Get('reports')
  async reports(@Query('period') period = 'month', @Query('date') dateInput?: string) {
    if (!['day', 'month', 'year'].includes(period)) throw new BadRequestException('Escolhe um período diário, mensal ou anual.');
    const date = dateInput ?? new Date().toISOString().slice(0, 10);
    const parsedDate = new Date(`${date}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
      throw new BadRequestException('Indica uma data válida no formato AAAA-MM-DD.');
    }
    const [year, month, day] = date.split('-');
    const start = period === 'year' ? `${year}-01-01` : period === 'month' ? `${year}-${month}-01` : `${year}-${month}-${day}`;
    const interval = period === 'year' ? 'YEAR' : period === 'month' ? 'MONTH' : 'DAY';
    const [accounts, menus, orders, upgrades, auditActions, topRestaurants, activeStaff] = await Promise.all([
      this.db.rows(
        `SELECT role, status, COUNT(*) AS total FROM users
         WHERE created_at >= ? AND created_at < DATE_ADD(?, INTERVAL 1 ${interval}) GROUP BY role, status`, [start, start],
      ),
      this.db.rows(
        `SELECT COUNT(*) AS total, SUM(is_published = 1) AS published FROM menus
         WHERE created_at >= ? AND created_at < DATE_ADD(?, INTERVAL 1 ${interval})`, [start, start],
      ),
      this.db.rows(
        `SELECT currency, status, COUNT(*) AS total,
         SUM(CASE WHEN status IN ('APPROVED','PREPARING','READY','COMPLETED') THEN total ELSE 0 END) AS revenue
         FROM orders WHERE created_at >= ? AND created_at < DATE_ADD(?, INTERVAL 1 ${interval})
         GROUP BY currency, status`, [start, start],
      ),
      this.db.rows(
        `SELECT currency, status, COUNT(*) AS total, SUM(CASE WHEN status = 'APPROVED' THEN COALESCE(amount, 0) ELSE 0 END) AS revenue
         FROM upgrade_requests WHERE created_at >= ? AND created_at < DATE_ADD(?, INTERVAL 1 ${interval})
         GROUP BY currency, status`, [start, start],
      ),
      this.db.rows(
        `SELECT action, entity_type, outcome, COUNT(*) AS total FROM audit_logs
         WHERE created_at >= ? AND created_at < DATE_ADD(?, INTERVAL 1 ${interval})
         GROUP BY action, entity_type, outcome ORDER BY total DESC LIMIT 20`, [start, start],
      ),
      this.db.rows(
        `SELECT u.id AS owner_id, u.name AS restaurant_owner, cp.company_name, COUNT(o.id) AS orders_count,
         COALESCE(SUM(CASE WHEN o.status IN ('APPROVED','PREPARING','READY','COMPLETED') THEN o.total ELSE 0 END), 0) AS revenue,
         COALESCE(MAX(o.currency), 'AOA') AS currency
         FROM users u LEFT JOIN company_profiles cp ON cp.user_id = u.id
         LEFT JOIN orders o ON o.company_owner_id = u.id AND o.created_at >= ? AND o.created_at < DATE_ADD(?, INTERVAL 1 ${interval})
         WHERE u.role = 'OWNER' GROUP BY u.id, u.name, cp.company_name
         ORDER BY orders_count DESC, revenue DESC LIMIT 20`, [start, start],
      ),
      this.db.rows(
        `SELECT actor_user_id AS id, actor_name AS name, COUNT(*) AS actions,
         SUM(outcome = 'FAILURE') AS failed_actions FROM audit_logs
         WHERE actor_role = 'PLATFORM_STAFF' AND created_at >= ? AND created_at < DATE_ADD(?, INTERVAL 1 ${interval})
         GROUP BY actor_user_id, actor_name ORDER BY actions DESC LIMIT 20`, [start, start],
      ),
    ]);
    return { data: { period, date, start_date: start, accounts, menus: menus[0], orders, upgrades, audit_actions: auditActions, top_restaurants: topRestaurants, platform_staff: activeStaff } };
  }
}