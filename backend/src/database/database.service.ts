import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createPool, Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import bcrypt from 'bcryptjs';

type SqlValue = string | number | boolean | null | Date | Buffer;

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly pool: Pool;

  constructor() {
    const required = ['DB_HOST', 'DB_USER', 'DB_NAME', 'JWT_SECRET'];
    const missing = required.filter((key) => !process.env[key]);
    if (missing.length) throw new Error(`Configuração obrigatória ausente: ${missing.join(', ')}`);
    if ((process.env.JWT_SECRET?.length ?? 0) < 32) throw new Error('JWT_SECRET deve ter pelo menos 32 caracteres.');
    this.pool = createPool({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT ?? 3306),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD ?? '',
      database: process.env.DB_NAME,
      waitForConnections: true,
      connectionLimit: 10,
      decimalNumbers: false,
      charset: 'utf8mb4',
    });
  }

  async onModuleInit() {
    await this.pool.query('SELECT 1');
    const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
    if (!ADMIN_NAME || !ADMIN_EMAIL || !ADMIN_PASSWORD) return;
    if (ADMIN_PASSWORD.length < 12) throw new Error('ADMIN_PASSWORD deve ter pelo menos 12 caracteres.');
    const hash = await bcrypt.hash(ADMIN_PASSWORD, 12);
    await this.pool.execute(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES (?, ?, ?, 'ADMIN') ON DUPLICATE KEY UPDATE email = VALUES(email)`,
      [ADMIN_NAME, ADMIN_EMAIL.toLowerCase(), hash],
    );
  }

  async onModuleDestroy() { await this.pool.end(); }

  async rows<T extends RowDataPacket = RowDataPacket>(sql: string, values: SqlValue[] = []): Promise<T[]> {
    const [rows] = await this.pool.execute<RowDataPacket[]>(sql, values);
    return rows as T[];
  }

  async execute(sql: string, values: SqlValue[] = []) {
    const [result] = await this.pool.execute<ResultSetHeader>(sql, values);
    return result;
  }

  async transaction<T>(work: (connection: PoolConnection) => Promise<T>): Promise<T> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const result = await work(connection);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}
