import { describe, expect, it, vi } from 'vitest';
import { AuditLogService, sanitizeAuditDetails } from './audit-log.service.js';
import type { AuditEvent } from './audit-log.service.js';
import type { DatabaseService } from '../database/database.service.js';

describe('sanitizeAuditDetails', () => {
  it('removes password and token fields recursively', () => {
    expect(sanitizeAuditDetails({ name: 'Menu', password: 'secret', nested: { access_token: 'secret', status: 'ACTIVE' } })).toEqual({
      name: 'Menu', nested: { status: 'ACTIVE' },
    });
  });

  it('removes customer and payment details from audit payloads', () => {
    expect(sanitizeAuditDetails({ input: {
      customer_name: 'Ana', customer_phone: '923000000', delivery_address: 'Rua 1',
      payment_instructions: 'IBAN AO06...', items: '[{"id":1}]', status: 'PENDING',
    } })).toEqual({ input: { status: 'PENDING' } });
  });
});

describe('AuditLogService', () => {
  it('returns immediately and queues database insertion in the background', async () => {
    let releaseInsert!: () => void;
    const execute = vi.fn(() => new Promise<void>(resolve => { releaseInsert = resolve; }));
    const service = new AuditLogService({ execute } as unknown as DatabaseService);
    const event: AuditEvent = {
      actorUserId: 7,
      actorName: 'Ana',
      actorEmail: 'ana@example.com',
      actorRole: 'OWNER',
      action: 'POST /menus',
      method: 'POST',
      route: '/menus',
      entityType: 'menu',
      entityId: '12',
      outcome: 'SUCCESS',
      httpStatus: 201,
      ipAddress: null,
      userAgent: null,
      details: { name: 'Menu principal' },
      createdAt: new Date(),
    };

    expect(service.record(event)).toBeUndefined();
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(execute).toHaveBeenCalledOnce();
    releaseInsert();
    await new Promise<void>(resolve => setImmediate(resolve));
  });
});