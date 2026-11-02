import bcrypt from 'bcryptjs';
import { describe, expect, it, vi } from 'vitest';
import { AdminController } from './admin.controller.js';
import type { DatabaseService } from '../database/database.service.js';
import type { UploadsService } from '../uploads/uploads.service.js';
import type { AuditLogService } from '../audit/audit-log.service.js';

describe('AdminController owner creation', () => {
  it('creates an active owner, restaurant profile and Free subscription in one transaction', async () => {
    const statements: { sql: string; values?: unknown[] }[] = [];
    const connection = {
      execute: vi.fn(async (sql: string, values?: unknown[]) => {
        statements.push({ sql, values });
        if (sql.startsWith('SELECT id FROM plans')) return [[{ id: 2 }], []];
        if (sql.startsWith('INSERT INTO users')) return [{ insertId: 42 }, []];
        return [{ affectedRows: 1 }, []];
      }),
    };
    const db = { transaction: vi.fn(async (work: (connection: typeof connection) => Promise<number>) => work(connection)) };
    const controller = new AdminController(
      db as unknown as DatabaseService,
      {} as UploadsService,
      {} as AuditLogService,
    );

    const response = await controller.createOwner({
      name: ' Ana Silva ',
      company_name: ' Restaurante da Ana ',
      email: ' ANA@example.com ',
    });

    expect(db.transaction).toHaveBeenCalledOnce();
    expect(statements.map(({ sql }) => sql)).toEqual([
      "SELECT id FROM plans WHERE slug = 'free' AND is_active = 1 LIMIT 1",
      "INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'OWNER')",
      'INSERT INTO user_subscriptions (user_id, plan_id) VALUES (?, ?)',
      'INSERT INTO company_profiles (user_id, company_name) VALUES (?, ?)',
    ]);
    expect(statements[1].values?.slice(0, 2)).toEqual(['Ana Silva', 'ana@example.com']);
    const initialPassword = response.data.initial_password;
    expect(initialPassword).toMatch(/^[a-z]{6}[2-9]{2}$/);
    expect(await bcrypt.compare(initialPassword, String(statements[1].values?.[2]))).toBe(true);
    expect(response.data).toEqual({
      id: 42,
      name: 'Ana Silva',
      email: 'ana@example.com',
      company_name: 'Restaurante da Ana',
      role: 'OWNER',
      status: 'ACTIVE',
      initial_password: initialPassword,
    });
  });
});