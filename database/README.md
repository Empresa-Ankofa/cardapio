# Base de dados

`schema.sql` é a fonte oficial da estrutura. Cria `menu_saas` caso ainda não exista, seleciona-a, cria tabelas InnoDB com `utf8mb4` e insere Free, Starter e Pro sem substituir preços/configurações já existentes. Não executa `DROP` nem apaga instalações.

## Execução

Com o serviço MySQL 8.0+ ativo e um utilizador com permissão de criar base de dados:

```powershell
Get-Content -Raw database/schema.sql | mysql -u root -p
```

No MySQL Workbench ou phpMyAdmin, abre e executa o conteúdo integral de `schema.sql`. Confirma que o schema ativo é `menu_saas` e que as dez tabelas foram criadas, incluindo `pending_registrations` e `password_reset_tokens`.

Em instalações existentes, volta a executar `schema.sql`: os comandos `CREATE TABLE IF NOT EXISTS` criam `company_profiles`, `password_reset_tokens` e `pending_registrations` sem apagar tabelas ou registos já existentes.

Para atualizar apenas uma instalação existente para a recuperação de senha, seleciona primeiro a base de dados atual no phpMyAdmin e executa `add-password-reset-tokens.sql`. Esse ficheiro não escolhe nem cria uma base de dados e não apaga dados.

Para ativar a confirmação de email no registo numa instalação existente, seleciona a mesma base no phpMyAdmin e executa também `add-email-verification.sql`. Ele cria apenas `pending_registrations` e não altera contas existentes.

Depois configura `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` e `DB_NAME` em `backend/.env`. A aplicação não executa migrations nem cria tabelas no arranque. O primeiro administrador é criado pela API a partir de `ADMIN_NAME`, `ADMIN_EMAIL` e `ADMIN_PASSWORD`; não existe credencial privilegiada no SQL.
