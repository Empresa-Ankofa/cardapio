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
    try {
      const timerId = `[DB.rows-${Date.now()}-${Math.random()}]`;
      console.log('📌 [DB.rows] Executando query:', sql);
      console.log('📊 [DB.rows] Valores:', values);
      console.time(timerId);
      
      const [rows] = await this.pool.execute<RowDataPacket[]>(sql, values);
      
      console.timeEnd(timerId);
      console.log('✅ [DB.rows] Sucesso! Registos retornados:', rows.length);
      
      return rows as T[];
    } catch (error) {
      console.error('❌ [DB.rows] ERRO:', error);
      console.error('📌 SQL:', sql);
      console.error('📊 Valores:', values);
      console.error('⚠️ Detalhes do erro:', {
        message: (error as Error).message,
        code: (error as any)?.code,
        errno: (error as any)?.errno,
        sqlState: (error as any)?.sqlState,
        sqlMessage: (error as any)?.sqlMessage,
      });
      throw error;
    }
  }

  async execute(sql: string, values: SqlValue[] = []) {
    try {
      const timerId = `[DB.execute-${Date.now()}-${Math.random()}]`;
      console.log('📌 [DB.execute] Executando:', sql);
      console.log('📊 [DB.execute] Valores:', values);
      console.time(timerId);
      
      const [result] = await this.pool.execute<ResultSetHeader>(sql, values);
      
      console.timeEnd(timerId);
      console.log('✅ [DB.execute] Sucesso!', { affectedRows: result.affectedRows, insertId: result.insertId });
      
      return result;
    } catch (error) {
      console.error('❌ [DB.execute] ERRO:', error);
      console.error('📌 SQL:', sql);
      console.error('📊 Valores:', values);
      console.error('⚠️ Detalhes:', {
        message: (error as Error).message,
        code: (error as any)?.code,
        errno: (error as any)?.errno,
        sqlState: (error as any)?.sqlState,
        sqlMessage: (error as any)?.sqlMessage,
      });
      throw error;
    }
  }

  async transaction<T>(work: (connection: PoolConnection) => Promise<T>): Promise<T> {
    const connection = await this.pool.getConnection();
    try {
      console.log('🔄 [DB.transaction] Iniciando transação');
      await connection.beginTransaction();
      console.log('✅ [DB.transaction] beginTransaction() chamado');
      
      const result = await work(connection);
      
      console.log('💾 [DB.transaction] Fazendo commit...');
      await connection.commit();
      console.log('✅ [DB.transaction] Commit bem-sucedido!');
      
      return result;
    } catch (error) {
      console.error('❌ [DB.transaction] ERRO - Rollback iniciado:', error);
      try {
        await connection.rollback();
        console.log('✅ [DB.transaction] Rollback bem-sucedido');
      } catch (rollbackError) {
        console.error('❌ [DB.transaction] ERRO no rollback:', rollbackError);
      }
      throw error;
    } finally {
      connection.release();
      console.log('🔄 [DB.transaction] Conexão liberada');
    }
  }
}
