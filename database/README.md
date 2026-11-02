# Base de dados

`schema.sql` é a fonte oficial da estrutura. Cria `menu_saas` caso ainda não exista, seleciona-a, cria tabelas InnoDB com `utf8mb4` e insere Free, Starter e Pro sem substituir preços/configurações já existentes. Não executa `DROP` nem apaga instalações.

## Execução

Com o serviço MySQL 8.0+ ativo e um utilizador com permissão de criar base de dados:

```powershell
Get-Content -Raw database/schema.sql | mysql -u root -p
```

No MySQL Workbench ou phpMyAdmin, abre e executa o conteúdo integral de `schema.sql`. Confirma que o schema ativo é `menu_saas` e que as tabelas foram criadas, incluindo `pending_registrations` (legada, sem uso pela aplicação), `password_reset_tokens` e `audit_logs`.

Em instalações existentes, volta a executar `schema.sql`: os comandos `CREATE TABLE IF NOT EXISTS` criam as tabelas auxiliares sem apagar tabelas ou registos já existentes.

Para atualizar apenas uma instalação existente para a recuperação de senha, seleciona primeiro a base de dados atual no phpMyAdmin e executa `add-password-reset-tokens.sql`. Esse ficheiro não escolhe nem cria uma base de dados e não apaga dados.

O registo público e a confirmação de email foram desativados. Instalações antigas podem manter a tabela `pending_registrations`; a aplicação já não a consulta e não é necessário executar uma migração para atualizar.

Para ativar vídeos de apresentação em menus já existentes, executa `add-menu-video.sql` na base de dados selecionada. O vídeo é opcional; aceita MP4/WebM até 12 MB e a interface limita a duração a 15 segundos.

Para ativar o histórico de atividades numa instalação existente, executa `add-audit-logs.sql` na base selecionada antes de atualizar a API. A inserção é feita em background; ações de escrita e autenticação são enfileiradas sem aguardar a gravação no pedido HTTP.

Para ativar a equipa e os pedidos com comprovativo, faz uma cópia de segurança e executa `add-orders-and-staff.sql` uma única vez, depois de `schema.sql` e antes de atualizar a API. A migração acrescenta o papel STAFF, liga cada funcionário ao único dono da empresa, adiciona as definições de entrega e transferência e cria as tabelas de pedidos. Não voltes a executá-la numa base já migrada, pois os `ALTER TABLE` não são repetíveis. Se o histórico ainda não estiver ativo nessa instalação, executa também `add-audit-logs.sql` uma vez; pedidos e funcionários usam a mesma tabela de auditoria existente.

Para atribuir permissões individuais aos funcionários numa instalação que já tem `add-orders-and-staff.sql`, faz uma nova cópia de segurança e executa `add-staff-permissions.sql` uma única vez, depois da migração de equipa e antes de atualizar a API. Funcionários existentes começam com acesso a Pedidos; o dono pode então habilitar Visão geral, Menus e Relatórios na página Equipa. Esta migração também não deve ser repetida.

Os relatórios de atividade da equipa usam `audit_logs`. Se essa tabela ainda não existir na base de produção, executa `add-audit-logs.sql` antes de atualizar a API para esta versão. O funcionário consulta apenas a própria atividade; o dono pode consultar todos os funcionários ou selecionar um.

Para substituir os dados de pagamento em texto livre por métodos estruturados, faz uma cópia de segurança e executa `add-company-payment-methods.sql` uma única vez, depois de `add-orders-and-staff.sql` e antes de atualizar a API. A migração cria métodos IBAN, Express e personalizados, copia o conteúdo antigo de `payment_instructions` para um método personalizado e prepara a referência do método nos pedidos. Não a executes novamente.

Para ativar pagamentos em dinheiro, faz uma cópia de segurança e executa `add-cash-payment.sql` uma única vez, depois de `add-orders-and-staff.sql` e `add-company-payment-methods.sql`, antes de atualizar a API. A migração adiciona a preferência do restaurante, identifica a modalidade do pedido e permite pedidos sem comprovativo; pedidos existentes ficam como transferências. Não a executes novamente.

Para ativar pedidos pós-pagos e o registo de pagamentos recebidos, faz uma cópia de segurança e executa `add-order-payment-status.sql` uma única vez, depois de `add-cash-payment.sql` e antes de atualizar a API. A migração adiciona a opção de consumo no restaurante, mesa, estado/método de pagamento e funcionário que marcou como pago. Transferências antigas já validadas são marcadas como pagas. Não a executes novamente.

Para encurtar as novas referências dos pedidos, executa `short-order-codes.sql` uma única vez antes de atualizar a API. A migração conserva referências antigas e permite guardar as novas referências de quatro caracteres sem espaços de preenchimento. Não a executes novamente.

Para ativar pagamentos de upgrades e a equipa administrativa, faz uma cópia de segurança e executa `add-platform-commerce-admin.sql` uma única vez, depois de `add-staff-permissions.sql` e antes de atualizar a API. A migração acrescenta `PLATFORM_STAFF`, permissões por tela, convites da plataforma, métodos de pagamento globais e campos opcionais de valor/comprovativo nas solicitações existentes. Em produção, executa apenas as migrações que ainda não foram aplicadas; nenhuma destas migrações com `ALTER TABLE` pode ser repetida.

Para ativar o perfil de gerente, faz uma cópia de segurança e executa `add-manager-role.sql` uma única vez, depois de `add-platform-commerce-admin.sql` e antes de atualizar a API. A migração permite `MANAGER` no campo `users.role`; não a executes novamente numa instalação já atualizada.

Os convites de restaurante e da plataforma dependem de SMTP configurado no backend. Os comprovativos de pedidos e upgrades são guardados em `backend/private-uploads`, fora da pasta pública `/uploads`; inclui essa pasta nas cópias de segurança e restringe o acesso ao servidor.

Depois configura `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` e `DB_NAME` em `backend/.env`. A aplicação não executa migrations nem cria tabelas no arranque. O primeiro administrador é criado pela API a partir de `ADMIN_NAME`, `ADMIN_EMAIL` e `ADMIN_PASSWORD`; não existe credencial privilegiada no SQL.
