const fs = require('fs');
const mysql = require('mysql2/promise');

async function seedDatabase() {
  const configs = [
    { host: 'localhost', user: 'cardapio', password: 'cardapio', database: 'menu_saas', port: 3306 },
    { host: 'localhost', user: 'root', password: 'root', database: 'menu_saas', port: 3306 },
    { host: 'localhost', user: 'root', password: '', database: 'menu_saas', port: 3306 },
    { host: '127.0.0.1', user: 'root', password: '', database: 'menu_saas', port: 3306 },
  ];

  let connection;
  for (const config of configs) {
    try {
      connection = await mysql.createConnection(config);
      console.log(`✅ Conectado com ${config.user}@${config.host}`);
      break;
    } catch (err) {
      console.log(`❌ Tentativa com ${config.user}: ${err.code}`);
    }
  }

  if (!connection) {
    console.error('❌ Não foi possível conectar ao banco de dados');
    process.exit(1);
  }

  try {
    const sql = fs.readFileSync('../create-test-data.sql', 'utf-8');
    
    // Divide o SQL em statements
    const statements = sql.split(';').filter(s => s.trim());
    
    for (const statement of statements) {
      if (statement.trim()) {
        console.log('Executando:', statement.substring(0, 50) + '...');
        await connection.execute(statement);
      }
    }

    console.log('✅ Dados de teste criados com sucesso!');
    console.log('Email: admin@test.ao');
    console.log('Senha: Admin@12345');
    console.log('');
    console.log('Email Owner: owner@test.ao');
    console.log('Senha Owner: Test@1234');
  } finally {
    await connection.end();
  }
}

seedDatabase().catch(err => {
  console.error('❌ Erro:', err.message);
  process.exit(1);
});
