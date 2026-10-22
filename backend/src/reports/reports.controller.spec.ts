import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ReportsController } from './reports.controller.js';
import type { DatabaseService } from '../database/database.service.js';

describe('ReportsController staff activity', () => {
  it('limits staff to their own activity even when another employee ID is requested', async () => {
    const db = { rows: vi.fn() };
    const controller = new ReportsController(db as unknown as DatabaseService);

    await expect(controller.staffActivity(
      { user: { id: 12, role: 'STAFF', company_owner_id: 4 } } as never,
      'day', '2026-10-22', '13',
    )).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.rows).not.toHaveBeenCalled();
  });

  it('returns the owner-scoped activity summary and events for all staff', async () => {
    const db = { rows: vi.fn()
      .mockResolvedValueOnce([{ id: 12, name: 'Rita', total_actions: 3, successful_actions: 3, failed_actions: 0, last_activity: null }])
      .mockResolvedValueOnce([{ employee_id: 12, employee_name: 'Rita', action: 'PATCH /orders/:id/status' }]) };
    const controller = new ReportsController(db as unknown as DatabaseService);

    const response = await controller.staffActivity(
      { user: { id: 4, role: 'OWNER' } } as never,
      'day', '2026-10-22', 'all',
    );

    expect(response.data.employees).toHaveLength(1);
    expect(response.data.events[0].employee_name).toBe('Rita');
    expect(db.rows).toHaveBeenCalledTimes(2);
    expect(db.rows.mock.calls[0][1]).toEqual(['2026-10-22', '2026-10-22', 4]);
    expect(db.rows.mock.calls[1][1]).toEqual([4, '2026-10-22', '2026-10-22']);
  });
});