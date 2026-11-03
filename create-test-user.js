import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';

async function createTestUser() {
  const connection = await mysql.createConnection({
    host: 'localhost',
    user: 'root',
    password: 'root',
    database: 'menu_saas'
  });

  try {
    // Hash the password
    const password = 'Test@1234';
    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    // Create owner user
    const ownerEmail = 'owner@test.ao';
    const ownerName = 'Test Owner';
    const companyName = 'Doce Sabor';

    // Insert user
    const [userResult] = await connection.execute(
      'INSERT INTO users (name, email, password_hash, role, status) VALUES (?, ?, ?, ?, ?)',
      [ownerName, ownerEmail, passwordHash, 'OWNER', 'ACTIVE']
    );

    const userId = userResult.insertId;

    // Insert company profile
    await connection.execute(
      'INSERT INTO company_profiles (user_id, company_name) VALUES (?, ?)',
      [userId, companyName]
    );

    // Create a free subscription
    const [plansResult] = await connection.execute(
      'SELECT id FROM plans WHERE slug = ? LIMIT 1',
      ['free']
    );

    if (plansResult.length > 0) {
      const planId = plansResult[0].id;
      await connection.execute(
        'INSERT INTO user_subscriptions (user_id, plan_id, status) VALUES (?, ?, ?)',
        [userId, planId, 'ACTIVE']
      );
    }

    console.log('✅ Test user created successfully!');
    console.log(`Email: ${ownerEmail}`);
    console.log(`Password: ${password}`);
    console.log(`Company: ${companyName}`);
  } catch (error) {
    console.error('❌ Error creating test user:', error.message);
  } finally {
    await connection.end();
  }
}

createTestUser();
