#!/usr/bin/env node
// This script runs within the backend context to access the database

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

async function main() {
  const config = {
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '3306'),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME,
  };

  console.log(`Conectando com: ${config.user}@${config.host}:${config.port}/${config.database}`);

  let conn;
  try {
    conn = await mysql.createConnection(config);
    console.log('✅ Conectado!');

    // Criar admin
    const adminHash = await bcrypt.hash('Admin@12345', 12);
    const ownerHash = await bcrypt.hash('Test@1234', 12);

    // Admin
    await conn.execute(
      'INSERT IGNORE INTO users (name, email, password_hash, role, status) VALUES (?, ?, ?, ?, ?)',
      ['Admin Test', 'admin@test.ao', adminHash, 'ADMIN', 'ACTIVE']
    );

    // Owner
    const [ownerResult] = await conn.execute(
      'INSERT IGNORE INTO users (name, email, password_hash, role, status) VALUES (?, ?, ?, ?, ?)',
      ['Test Owner', 'owner@test.ao', ownerHash, 'OWNER', 'ACTIVE']
    );

    // Company profile para owner
    const [owner] = await conn.execute('SELECT id FROM users WHERE email = ?', ['owner@test.ao']);
    if (owner.length > 0) {
      const ownerId = owner[0].id;
      await conn.execute(
        'INSERT IGNORE INTO company_profiles (user_id, company_name) VALUES (?, ?)',
        [ownerId, 'Doce Sabor']
      );

      // Subscription
      const [plan] = await conn.execute('SELECT id FROM plans WHERE slug = ?', ['free']);
      if (plan.length > 0) {
        await conn.execute(
          'INSERT IGNORE INTO user_subscriptions (user_id, plan_id, status) VALUES (?, ?, ?)',
          [ownerId, plan[0].id, 'ACTIVE']
        );
      }
    }

    console.log('✅ Usuários criados!');
    console.log('Admin: admin@test.ao / Admin@12345');
    console.log('Owner: owner@test.ao / Test@1234');

  } catch (err) {
    console.error('❌', err.message);
    process.exit(1);
  } finally {
    if (conn) await conn.end();
  }
}

main();
