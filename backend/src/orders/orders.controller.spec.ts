import { describe, expect, it, vi } from 'vitest';
import { OrdersController } from './orders.controller.js';
import type { DatabaseService } from '../database/database.service.js';
import type { UploadsService } from '../uploads/uploads.service.js';
import type { AuditLogService } from '../audit/audit-log.service.js';

describe('OrdersController cash payment', () => {
  it('creates a cash order without payment method ID or proof upload', async () => {
    const statements: { sql: string; values?: unknown[] }[] = [];
    const connection = {
      execute: vi.fn(async (sql: string, values?: unknown[]) => {
        statements.push({ sql, values });
        if (sql.includes('SELECT m.id, m.name')) {
          return [[{ id: 8, name: 'Almoço', user_id: 3, offers_delivery: 1, accepts_cash: 1, currency: 'AOA' }], []];
        }
        if (sql.startsWith('SELECT id, name, price')) return [[{ id: 12, name: 'Funge', price: '100.00' }], []];
        if (sql.startsWith('INSERT INTO orders')) return [{ insertId: 31 }, []];
        return [{ affectedRows: 1 }, []];
      }),
    };
    const db = {
      rows: vi.fn().mockResolvedValue([{ user_id: 3 }]),
      transaction: vi.fn(async (work: (connection: typeof connection) => Promise<unknown>) => work(connection)),
    };
    const uploads = { saveOrderProof: vi.fn(), removeOrderProof: vi.fn() };
    const controller = new OrdersController(
      db as unknown as DatabaseService,
      uploads as unknown as UploadsService,
      {} as AuditLogService,
    );

    const response = await controller.createPublicOrder('almoco', {
      customer_name: 'Ana Silva',
      customer_phone: '+244900000000',
      fulfillment: 'PICKUP',
      payment_type: 'CASH',
      items: '[{"id":12,"quantity":1}]',
    }, undefined);

    const insert = statements.find(({ sql }) => sql.startsWith('INSERT INTO orders'));
    expect(response.data.tracking_token).toHaveLength(64);
    expect(insert?.values?.[3]).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
    expect(insert?.values?.slice(11)).toEqual(['CASH', null, 'Dinheiro no levantamento', null]);
    expect(uploads.saveOrderProof).not.toHaveBeenCalled();
  });
});