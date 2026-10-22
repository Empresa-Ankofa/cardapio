import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';

export interface AuditEvent {
  actorUserId: number | null;
  actorName: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  action: string;
  method: string;
  route: string;
  entityType: string;
  entityId: string | null;
  outcome: 'SUCCESS' | 'FAILURE';
  httpStatus: number;
  ipAddress: string | null;
  userAgent: string | null;
  details: unknown;
  createdAt: Date;
}

const sensitiveKey = /password|passphrase|token|secret|authorization|cookie|verification.?code|reset.?code|email|phone|address|iban|payment|proof|receipt|customer|items|rejection.?reason/i;

export function sanitizeAuditDetails(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined || typeof value === 'boolean' || typeof value === 'number') return value ?? null;
  if (typeof value === 'string') return value.slice(0, 1000);
  if (depth >= 4) return '[truncated]';
  if (Array.isArray(value)) return value.slice(0, 20).map(item => sanitizeAuditDetails(item, depth + 1));
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !sensitiveKey.test(key))
      .slice(0, 30)
      .map(([key, item]) => [key, sanitizeAuditDetails(item, depth + 1)]));
  }
  return String(value).slice(0, 1000);
}

@Injectable()
export class AuditLogService implements OnModuleDestroy {
  private readonly logger = new Logger(AuditLogService.name);
  private readonly queue: AuditEvent[] = [];
  private readonly maxQueueSize = 5000;
  private scheduled = false;
  private draining: Promise<void> | null = null;

  constructor(private readonly db: DatabaseService) {}

  record(event: AuditEvent): void {
    if (this.queue.length >= this.maxQueueSize) {
      this.logger.error('Fila de auditoria cheia; o evento foi descartado.');
      return;
    }
    this.queue.push({ ...event, details: sanitizeAuditDetails(event.details) });
    this.scheduleDrain();
  }

  async onModuleDestroy() {
    if (this.scheduled) await new Promise<void>(resolve => setImmediate(resolve));
    await this.drain();
  }

  private scheduleDrain() {
    if (this.scheduled || this.draining) return;
    this.scheduled = true;
    setImmediate(() => {
      this.scheduled = false;
      void this.drain().catch(error => this.logger.error('Falha ao processar a fila de auditoria.', error));
    });
  }

  private drain(): Promise<void> {
    if (this.draining) return this.draining;
    this.draining = this.flushQueue().finally(() => {
      this.draining = null;
      if (this.queue.length) this.scheduleDrain();
    });
    return this.draining;
  }

  private async flushQueue() {
    while (this.queue.length) {
      const batch = this.queue.splice(0, 100);
      const placeholders = batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
      const values = batch.flatMap(event => [
        event.actorUserId, event.actorName, event.actorEmail, event.actorRole, event.action,
        event.method, event.route, event.entityType, event.entityId, event.outcome,
        event.httpStatus, event.ipAddress, event.userAgent,
        event.details === null ? null : JSON.stringify(event.details), event.createdAt,
      ]);
      const sql = `INSERT INTO audit_logs
        (actor_user_id, actor_name, actor_email, actor_role, action, method, route, entity_type,
         entity_id, outcome, http_status, ip_address, user_agent, details, created_at)
        VALUES ${placeholders}`;

      let saved = false;
      for (let attempt = 0; attempt < 3 && !saved; attempt += 1) {
        try {
          await this.db.execute(sql, values);
          saved = true;
        } catch (error) {
          if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)));
          else this.logger.error(`Não foi possível gravar ${batch.length} eventos de auditoria após 3 tentativas.`, error);
        }
      }
    }
  }
}