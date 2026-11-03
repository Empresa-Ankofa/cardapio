async function main() {
  const mysql = require('mysql2/promise');
  const bcrypt = require('bcryptjs');
  
  // Tenta diferentes combinações de credenciais
  const configs = [
    { host: 'localhost', user: 'cardapio', password: 'cardapio', database: 'menu_saas', port: 3306 },
    { host: 'localhost', user: 'app', password: 'app', database: 'menu_saas', port: 3306 },
    { host: 'localhost', user: 'root', password: '', database: 'menu_saas', port: 3306 },
  ];

  let connection;
  for (const config of configs) {
    try {
      connection = await mysql.createConnection(config);
      console.log(`✅ Conectado com ${config.user}@${config.host}`);
      break;
    } catch (err) {
      console.log(`❌ ${config.user}: ${err.code}`);
    }
  }

  if (!connection) throw new Error('Falha de conexão');

  try {
    const password = 'Test@1234';
    const hash = await bcrypt.hash(password, 10);
    const email = 'owner@test.ao';
    const [existing] = await connection.execute('SELECT id FROM users WHERE email = ?', [email]);
    if (existing.length > 0) {
      console.log('✅ Usuário já existe!');
      console.log('Email: ' + email);
      console.log('Senha: ' + password);
    } else {
      const [result] = await connection.execute(
        'INSERT INTO users (name, email, password_hash, role, status) VALUES (?, ?, ?, ?, ?)',
        ['Test Owner', email, hash, 'OWNER', 'ACTIVE']
      );
      const userId = result.insertId;
      await connection.execute(
        'INSERT INTO company_profiles (user_id, company_name) VALUES (?, ?)',
        [userId, 'Doce Sabor']
      );
      const [plans] = await connection.execute('SELECT id FROM plans WHERE slug = ?', ['free']);
      if (plans.length > 0) {
        await connection.execute(
          'INSERT INTO user_subscriptions (user_id, plan_id, status) VALUES (?, ?, ?)',
          [userId, plans[0].id, 'ACTIVE']
        );
      }
      console.log('✅ Usuário criado com sucesso!');
      console.log('Email: ' + email);
      console.log('Senha: ' + password);
    }
  } finally {
    await connection.end();
  }
}

main().catch(err => { console.error('❌', err.message); process.exit(1); });
