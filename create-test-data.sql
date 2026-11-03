-- Script para criar usuários de teste e admin
-- Execute manualmente se necessário

-- Criar Admin (senha: Admin@12345 - hash bcrypt)
INSERT IGNORE INTO users (name, email, password_hash, role, status) 
VALUES ('Admin Test', 'admin@test.ao', '$2a$12$CxXrMeYNnHIzrr0d2FYEwedWqM5Qx0gQCPrqUqRkQx.RvxTgPe3fO', 'ADMIN', 'ACTIVE');

-- Criar Owner (senha: Test@1234 - hash bcrypt)
INSERT IGNORE INTO users (name, email, password_hash, role, status) 
VALUES ('Test Owner', 'owner@test.ao', '$2a$12$D1E8CMk3ZB3oHAzKa0.h6ODMX2tFk1SqCHM5.F8Xv7.G0Z6Z0Cy2i', 'OWNER', 'ACTIVE');

-- Criar perfil de empresa para o Owner
INSERT IGNORE INTO company_profiles (user_id, company_name) 
SELECT id, 'Doce Sabor' FROM users WHERE email = 'owner@test.ao';

-- Assinar ao plano Free
INSERT IGNORE INTO user_subscriptions (user_id, plan_id, status)
SELECT u.id, p.id, 'ACTIVE' 
FROM users u 
JOIN plans p ON p.slug = 'free' 
WHERE u.email = 'owner@test.ao';
