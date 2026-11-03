import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';

async function seedUser() {
  let connection;
  try {
    // Tenta diferentes configurações de conexão
    const configs = [
      {
        host: 'localhost',
        user: 'cardapio',
        password: 'cardapio',
        database: 'menu_saas'
      },
      {
        host: '127.0.0.1',
        user: 'cardapio',
        password: 'cardapio',
        database: 'menu_saas'
      },
      {
        host: 'localhost',
        user: 'root',
        password: 'cardapio',
        database: 'menu_saas'
      },
      {
        host: 'localhost',
        port: 3306,
        user: 'app',
        password: 'app',
        database: 'menu_saas'
      }
    ];

    for (const config of configs) {
      try {
        console.log('Tentando conectar com:', config.user + '@' + config.host);
        connection = await mysql.createConnection(config);
        console.log('✅ Conectado com sucesso!');
        break;
      } catch (err) {
        console.log('❌ Falhou:', err.code);
      }
    }

    if (!connection) {
      throw new Error('Não foi possível conectar com nenhuma configuração');
    }

    const password = 'Test@1234';
    const passwordHash = await bcrypt.hash(password, 10);

    const [existing] = await connection.execute(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      ['owner@test.ao']
    );

    if (existing.length > 0) {
      console.log('✅ Usuário já existe!');
    } else {
      const [result] = await connection.execute(
        'INSERT INTO users (name, email, password_hash, role, status) VALUES (?, ?, ?, ?, ?)',
        ['Test Owner', 'owner@test.ao', passwordHash, 'OWNER', 'ACTIVE']
      );

      const userId = result.insertId;
      console.log('✅ Usuário criado com ID:', userId);

      await connection.execute(
        'INSERT INTO company_profiles (user_id, company_name) VALUES (?, ?)',
        [userId, 'Doce Sabor']
      );

      const [plans] = await connection.execute('SELECT id FROM plans WHERE slug = ? LIMIT 1', ['free']);
      if (plans.length > 0) {
        await connection.execute(
          'INSERT INTO user_subscriptions (user_id, plan_id, status) VALUES (?, ?, ?)',
          [userId, plans[0].id, 'ACTIVE']
        );
      }
    }

    console.log('Email: owner@test.ao');
    console.log('Senha: Test@1234');

    await connection.end();
  } catch (error) {
    console.error('❌ Erro:', error.message);
    process.exit(1);
  }
}

seedUser();
