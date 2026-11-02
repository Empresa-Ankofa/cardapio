import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AdminGuard, AuthGuard } from '../common/auth.guard.js';
import { DatabaseService } from '../database/database.service.js';

@Controller('admin/audit-logs')
@UseGuards(AuthGuard, AdminGuard)
export class AuditController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async list(@Query() query: Record<string, string | undefined>) {
    const page = this.positiveInteger(query.page, 1, 1_000_000);
    const pageSize = this.positiveInteger(query.pageSize, 25, 100);
    const conditions: string[] = [];
    const values: (string | number)[] = [];
    const search = query.search?.trim().slice(0, 120);

    if (search) {
      const term = `%${search}%`;
      conditions.push('(actor_name LIKE ? OR actor_email LIKE ? OR action LIKE ? OR route LIKE ? OR entity_type LIKE ? OR CAST(details AS CHAR) LIKE ?)');
      values.push(term, term, term, term, term, term);
    }
    if (query.action) { conditions.push('action = ?'); values.push(query.action.slice(0, 255)); }
    if (query.outcome === 'SUCCESS' || query.outcome === 'FAILURE') {
      conditions.push('outcome = ?'); values.push(query.outcome);
    }
    if (query.role === 'ADMIN' || query.role === 'PLATFORM_STAFF' || query.role === 'OWNER' || query.role === 'MANAGER' || query.role === 'STAFF') {
      conditions.push('actor_role = ?'); values.push(query.role);
    }
    this.addDateCondition(query.from, 'created_at >= ?', '00:00:00.000', conditions, values);
    this.addDateCondition(query.to, 'created_at <= ?', '23:59:59.999', conditions, values);

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (page - 1) * pageSize;
    const [items, counts, actions] = await Promise.all([
      this.db.rows(
        `SELECT id, actor_user_id, actor_name, actor_email, actor_role, action, method, route,
         entity_type, entity_id, outcome, http_status, ip_address, user_agent, details, created_at
         FROM audit_logs ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
        [...values, pageSize, offset],
      ),
      this.db.rows(`SELECT COUNT(*) AS total FROM audit_logs ${where}`, values),
      this.db.rows('SELECT DISTINCT action FROM audit_logs ORDER BY action'),
    ]);

    return { data: {
      items,
      total: Number(counts[0]?.total ?? 0),
      page,
      pageSize,
      actions: actions.map(item => item.action as string),
    } };
  }

  private positiveInteger(value: string | undefined, fallback: number, max: number) {
    if (value === undefined) return fallback;
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < 1) throw new BadRequestException('Indica um número de página válido.');
    return Math.min(parsed, max);
  }

  private addDateCondition(
    value: string | undefined,
    condition: string,
    time: string,
    conditions: string[],
    values: (string | number)[],
  ) {
    if (!value) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
      throw new BadRequestException('Indica uma data válida no formato AAAA-MM-DD.');
    }
    conditions.push(condition);
    values.push(`${value} ${time}`);
  }
}