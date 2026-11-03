#!/usr/bin/env node
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const mysql = require('mysql2/promise');

async function main() {
  const config = {
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '3306'),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME,
  };

  const conn = await mysql.createConnection(config);

  try {
    // Pega o ID do usuário
    const [users] = await conn.execute('SELECT id FROM users WHERE email = ?', ['owner@test.ao']);
    if (!users.length) throw new Error('User not found');

    const userId = users[0].id;

    // Cria um menu publicado
    const [result] = await conn.execute(
      'INSERT INTO menus (user_id, name, slug, description, is_published) VALUES (?, ?, ?, ?, ?)',
      [userId, 'Doce Sabor', 'doce-sabor-' + Date.now(), 'Sobremesas deliciosas', 1]
    );

    const menuId = result.insertId;
    console.log('✅ Menu criado com ID:', menuId);

    // Cria uma categoria
    const [catResult] = await conn.execute(
      'INSERT INTO menu_categories (menu_id, name) VALUES (?, ?)',
      [menuId, 'Bolos']
    );

    const categoryId = catResult.insertId;

    // Cria um item/produto
    await conn.execute(
      'INSERT INTO menu_items (menu_id, category_id, name, price, description, is_available, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [menuId, categoryId, 'Bolo de Chocolate', 2500, 'Delicioso bolo de chocolate', 1, 1]
    );

    console.log('✅ Categoria e produto criados');

  } finally {
    await conn.end();
  }
}

main().catch(err => {
  console.error('❌', err.message);
  process.exit(1);
});
