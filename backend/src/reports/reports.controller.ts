import { BadRequestException, Controller, ForbiddenException, Get, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { AuthGuard } from '../common/auth.guard.js';
import { DatabaseService } from '../database/database.service.js';

type UserRequest = Request & {
  user: { id: number; role: string; company_owner_id?: number | null; can_view_reports?: boolean };
};

@Controller('reports')
@UseGuards(AuthGuard)
export class ReportsController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async report(@Req() request: UserRequest, @Query('period') periodInput = 'day', @Query('date') dateInput?: string) {
    const ownerId = this.ownerId(request);
    if (!['day', 'month', 'year'].includes(periodInput)) {
      throw new BadRequestException('Escolhe um período diário, mensal ou anual.');
    }
    const selectedDate = dateInput ?? new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(selectedDate) || Number.isNaN(Date.parse(`${selectedDate}T00:00:00Z`))) {
      throw new BadRequestException('Indica uma data válida no formato AAAA-MM-DD.');
    }
    const [year, month, day] = selectedDate.split('-');
    const startDate = periodInput === 'year' ? `${year}-01-01` : periodInput === 'month' ? `${year}-${month}-01` : `${year}-${month}-${day}`;
    const interval = periodInput === 'year' ? 'YEAR' : periodInput === 'month' ? 'MONTH' : 'DAY';
    const bucketFormat = periodInput === 'year' ? '%Y-%m' : periodInput === 'month' ? '%Y-%m-%d' : '%H:00';

    const [rows, series, topItems, paymentBreakdown] = await Promise.all([
      this.db.rows(
        `SELECT status, payment_status, currency, COUNT(*) AS order_count, COALESCE(SUM(total), 0) AS total
         FROM orders WHERE company_owner_id = ? AND created_at >= ?
         AND created_at < DATE_ADD(?, INTERVAL 1 ${interval}) GROUP BY status, payment_status, currency`,
        [ownerId, startDate, startDate],
      ),
      this.db.rows(
        `SELECT DATE_FORMAT(created_at, '${bucketFormat}') AS bucket, currency, COUNT(*) AS order_count,
         COALESCE(SUM(CASE WHEN payment_status = 'PAID' THEN total ELSE 0 END), 0) AS revenue
         FROM orders WHERE company_owner_id = ? AND created_at >= ?
         AND created_at < DATE_ADD(?, INTERVAL 1 ${interval}) GROUP BY bucket, currency ORDER BY bucket`,
        [ownerId, startDate, startDate],
      ),
      this.db.rows(
        `SELECT oi.item_name, SUM(oi.quantity) AS quantity, SUM(oi.line_total) AS total, o.currency
         FROM orders o JOIN order_items oi ON oi.order_id = o.id
         WHERE o.company_owner_id = ? AND o.payment_status = 'PAID'
         AND o.created_at >= ? AND o.created_at < DATE_ADD(?, INTERVAL 1 ${interval})
         GROUP BY oi.item_name, o.currency ORDER BY quantity DESC, total DESC LIMIT 10`,
        [ownerId, startDate, startDate],
      ),
      this.db.rows(
        `SELECT payment_type, paid_method, currency, COUNT(*) AS order_count, COALESCE(SUM(total), 0) AS total
         FROM orders WHERE company_owner_id = ? AND payment_status = 'PAID' AND created_at >= ?
         AND created_at < DATE_ADD(?, INTERVAL 1 ${interval})
         GROUP BY payment_type, paid_method, currency ORDER BY payment_type, paid_method, currency`,
        [ownerId, startDate, startDate],
      ),
    ]);

    const statusCounts: Record<string, number> = {};
    const revenueByCurrency: Record<string, number> = {};
    let ordersTotal = 0;
    for (const row of rows) {
      const count = Number(row.order_count);
      statusCounts[row.status] = (statusCounts[row.status] ?? 0) + count;
      ordersTotal += count;
      if (row.payment_status === 'PAID') {
        revenueByCurrency[row.currency] = (revenueByCurrency[row.currency] ?? 0) + Number(row.total);
      }
    }

    return { data: {
      period: periodInput,
      date: selectedDate,
      start_date: startDate,
      summary: { orders_total: ordersTotal, status_counts: statusCounts, revenue_by_currency: revenueByCurrency },
      series,
      top_items: topItems,
      payment_breakdown: paymentBreakdown,
    } };
  }

  @Get('staff-activity')
  async staffActivity(
    @Req() request: UserRequest,
    @Query('period') periodInput = 'day',
    @Query('date') dateInput?: string,
    @Query('employee_id') employeeInput?: string,
  ) {
    if (!['OWNER', 'MANAGER', 'STAFF'].includes(request.user.role)) {
      throw new ForbiddenException('Este relatório está disponível para a equipa do restaurante.');
    }
    const isManager = request.user.role === 'OWNER' || request.user.role === 'MANAGER';
    const ownerId = request.user.role === 'OWNER'
      ? Number(request.user.id)
      : Number(request.user.company_owner_id);
    if (!ownerId) throw new ForbiddenException('Não foi possível identificar o restaurante.');
    if (!['day', 'month', 'year'].includes(periodInput)) {
      throw new BadRequestException('Escolhe um período diário, mensal ou anual.');
    }
    const selectedDate = dateInput ?? new Date().toISOString().slice(0, 10);
    const parsedDate = new Date(`${selectedDate}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(selectedDate)
      || Number.isNaN(parsedDate.getTime())
      || parsedDate.toISOString().slice(0, 10) !== selectedDate) {
      throw new BadRequestException('Indica uma data válida no formato AAAA-MM-DD.');
    }
    const [year, month, day] = selectedDate.split('-');
    const startDate = periodInput === 'year' ? `${year}-01-01` : periodInput === 'month' ? `${year}-${month}-01` : `${year}-${month}-${day}`;
    const interval = periodInput === 'year' ? 'YEAR' : periodInput === 'month' ? 'MONTH' : 'DAY';

    let employeeId: number | null = null;
    if (!isManager) {
      employeeId = Number(request.user.id);
      if (employeeInput && Number(employeeInput) !== employeeId) {
        throw new ForbiddenException('Só podes consultar o teu próprio relatório de atividade.');
      }
    } else if (employeeInput && employeeInput !== 'all') {
      employeeId = Number(employeeInput);
      if (!Number.isSafeInteger(employeeId) || employeeId < 1) throw new BadRequestException('Funcionário inválido.');
      const [member] = await this.db.rows(
        "SELECT id FROM users WHERE id = ? AND company_owner_id = ? AND role IN ('STAFF', 'MANAGER') LIMIT 1", [employeeId, ownerId],
      );
      if (!member) throw new BadRequestException('Este funcionário não pertence ao restaurante.');
    }

    const filterValues = employeeId === null ? [ownerId] : [ownerId, employeeId];
    const [employees, events] = await Promise.all([
      this.db.rows(
        `SELECT u.id, u.name, COUNT(a.id) AS total_actions,
         COALESCE(SUM(CASE WHEN a.outcome = 'SUCCESS' THEN 1 ELSE 0 END), 0) AS successful_actions,
         COALESCE(SUM(CASE WHEN a.outcome = 'FAILURE' THEN 1 ELSE 0 END), 0) AS failed_actions,
         MAX(a.created_at) AS last_activity
         FROM users u LEFT JOIN audit_logs a ON a.actor_user_id = u.id AND a.actor_role IN ('STAFF', 'MANAGER')
         AND a.created_at >= ? AND a.created_at < DATE_ADD(?, INTERVAL 1 ${interval})
         WHERE u.company_owner_id = ? AND u.role IN ('STAFF', 'MANAGER') ${employeeId === null ? '' : 'AND u.id = ?'}
         GROUP BY u.id, u.name ORDER BY total_actions DESC, u.name`,
        [startDate, startDate, ...filterValues],
      ),
      this.db.rows(
        `SELECT a.actor_user_id AS employee_id, a.actor_name AS employee_name, a.action, a.entity_type,
         a.entity_id, a.outcome, a.http_status, a.created_at
         FROM audit_logs a JOIN users u ON u.id = a.actor_user_id
         WHERE u.company_owner_id = ? AND u.role IN ('STAFF', 'MANAGER') AND a.actor_role IN ('STAFF', 'MANAGER')
         AND a.created_at >= ? AND a.created_at < DATE_ADD(?, INTERVAL 1 ${interval})
         ${employeeId === null ? '' : 'AND u.id = ?'}
         ORDER BY a.created_at DESC LIMIT 500`,
        employeeId === null ? [ownerId, startDate, startDate] : [ownerId, startDate, startDate, employeeId],
      ),
    ]);

    return { data: { period: periodInput, date: selectedDate, start_date: startDate, employees, events } };
  }

  private ownerId(request: UserRequest) {
    if (request.user.role === 'OWNER') return Number(request.user.id);
    if (request.user.role === 'MANAGER' && request.user.company_owner_id) return Number(request.user.company_owner_id);
    if (request.user.role === 'STAFF' && request.user.can_view_reports && request.user.company_owner_id) {
      return Number(request.user.company_owner_id);
    }
    throw new ForbiddenException('Não tens permissão para consultar os relatórios.');
  }
}