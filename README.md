# Cardápio

SaaS de demonstração para criar, gerir e publicar cardápios digitais com URL público e QR Code. A API aplica isolamento por proprietário, autenticação e limites comerciais no servidor.

## Funcionalidades

- Criação de contas OWNER reservada ao admin da plataforma; senha com bcrypt e sessão JWT.
- Recuperação de palavra-passe por email SMTP com token de uso único e validade de 20 minutos.
- Subscrição Free automática e limite de 3 menus aplicado numa transação MySQL.
- Criação, edição, publicação e remoção de menus; gestão de categorias e produtos.
- Pagamento por transferência com comprovativo, dinheiro na entrega/levantamento ou pós-pago no restaurante; relatórios contam apenas valores recebidos.
- Identidade pública da empresa (nome e logótipo) separada do nome de cada cardápio.
- Upload de capa, imagens de produtos, logótipo comercial e foto de perfil, isolados por IDs de empresa/menu.
- Página pública mobile-first e QR Code gerado localmente, copiável, descarregável e imprimível.
- Solicitações de upgrade persistidas e painel ADMIN para gerir planos, utilizadores e decisões.
- SQL manual, sem ORM, e respostas de API em JSON.

## Stack

- Frontend: Vue 3, TypeScript, Vite, Vue Router, Fetch, CSS próprio, `qrcode` e Lucide.
- Backend: NestJS 11, TypeScript, `mysql2`, Multer, JWT, bcryptjs, class-validator e class-transformer.
- Base de dados: MySQL 8.0+ / InnoDB / utf8mb4.

## Requisitos

Node.js 20.19+ ou 22.12+ (LTS recomendado), npm e MySQL 8.0+. Não utiliza Docker.

## Pastas

- `frontend/`: aplicação Vue.
- `backend/`: API NestJS.
- `database/schema.sql`: fonte oficial da estrutura e planos iniciais.
- `docs/API.md`: endpoints e exemplos.
- [docs/GUIA-UTILIZADOR.md](docs/GUIA-UTILIZADOR.md): manual detalhado para proprietários, gerentes, funcionários e clientes.

## Instalação local

1. Cria a base de dados executando o SQL na raiz do projeto:

   ```powershell
   Get-Content -Raw database/schema.sql | mysql -u root -p
   ```

   Também podes abrir `database/schema.sql` no MySQL Workbench ou phpMyAdmin. Mais detalhes em [database/README.md](database/README.md).

2. Copia os exemplos de ambiente:

   ```powershell
   Copy-Item backend/.env.example backend/.env
   Copy-Item frontend/.env.example frontend/.env
   ```

3. Edita `backend/.env` com os dados locais do MySQL. Define `JWT_SECRET` com pelo menos 32 caracteres e substitui a senha de exemplo do administrador. `PUBLIC_API_URL` pode ser definido para a origem pública da API; por omissão usa `http://localhost:3000`. Copia `PLATFORM_WHATSAPP_NUMBER` e `PLATFORM_CONTACT_EMAIL` de `backend/contact-settings.example` para `backend/.env`; usa o WhatsApp em formato internacional, apenas com dígitos. Para recuperação de senha, configura também as variáveis de `backend/mail-settings.example` no ambiente do backend. Não publiques ficheiros `.env` nem senhas.

4. Configura o SMTP em `backend/.env` a partir de `backend/mail-settings.example` para envio dos links de recuperação de senha e convites de equipa. Define `FRONTEND_URL` com a origem pública do frontend para os links abrirem no endereço correto.

5. Instala e inicia a API:

   ```powershell
   Set-Location backend
   npm install
   npm run start:dev
   ```

   A API fica em `http://localhost:3000/api`. No arranque, se `ADMIN_NAME`, `ADMIN_EMAIL` e `ADMIN_PASSWORD` estiverem definidos, o administrador é criado apenas quando o email ainda não existe. Uma senha já existente nunca é redefinida.

6. Noutro terminal, instala e inicia o frontend:

   ```powershell
   Set-Location frontend
   npm install
   npm run dev
   ```

   Abre `http://localhost:5173`. Se a API ou frontend usarem outros endereços, atualiza `FRONTEND_URL`, `VITE_API_URL` e `VITE_PUBLIC_APP_URL`.

Para envio SMTP pelo cPanel, configura no Node.js Setup `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` e `SMTP_FROM` conforme `backend/mail-settings.example`. A senha da caixa de email deve ficar apenas no ambiente do servidor, nunca no GitHub.

## Utilização

Contas OWNER e restaurantes são criados pela administração em `/admin/users`, com o plano Free atribuído automaticamente e sem convite ou email de confirmação. A senha temporária é gerada automaticamente, mostrada ao administrador e deve ser partilhada diretamente com o proprietário; recomenda-se alterá-la após o primeiro acesso. Funcionários são criados diretamente em “Equipa”, também com senha temporária entregue pelo proprietário, sem convite por email. “Esqueci-me da palavra-passe” envia um link de recuperação válido por 20 minutos. Novas senhas aceitam no mínimo 4 caracteres. Em “Perfil e empresa” podes atualizar nome, logótipo e foto. Cria menus, carrega imagens, adiciona produtos e publica.

Em “Equipa”, o proprietário pode criar funcionários ou gerentes. O gerente gere menus, pedidos, relatórios, equipa, identidade do restaurante e métodos de pagamento, sempre limitado ao restaurante associado. A gestão de planos e as áreas administrativas da plataforma continuam reservadas ao proprietário ou à administração, respetivamente. Para ativar o papel numa base existente, aplica `database/add-manager-role.sql` depois das migrações anteriores.

O endereço público do menu é só de leitura e acompanha o nome automaticamente, sem acentos ou caracteres especiais. Ao mudar o nome de um menu existente e guardar, o link público muda; volta a descarregar e partilhar o QR Code atualizado.

Após criar um menu, a lista “Os meus menus” é atualizada sem redirecionamento. Usa o botão “Produtos” no cartão do menu para adicionar produtos quando quiseres.

A preparação de imagens e vídeos e os uploads mostram um indicador central e bloqueiam temporariamente a interação. A percentagem corresponde ao envio real dos ficheiros (ponderada pelo tamanho quando há vários); a validação local e a espera pela resposta do servidor são indicadas como processamento, sem simular percentagens. Os ficheiros escolhidos no formulário de menu são enviados ao guardar.

As imagens são guardadas em `backend/uploads/companies/{userId}/menus/{menuId}`, `backend/uploads/companies/{userId}/brand` e `backend/uploads/users/{userId}/profile`. A pasta não está no `.gitignore` e contém um `.gitkeep`, conforme pedido. Se adicionares imagens carregadas ao GitHub, elas passam a fazer parte do repositório; não uses fotos privadas ou dados que não devam ser públicos.

O plano Free aceita três menus. Na tentativa do quarto, a API responde com `403 MENU_LIMIT_REACHED`; a interface encaminha para os planos. Um pedido permanece pendente até um administrador o aprovar/rejeitar. A aprovação nesta demo é ativação manual, sem confirmação nem processamento de pagamento.

## Testes e builds

Na pasta `backend/`:

```powershell
npm test
npm run build
```

Na pasta `frontend/`:

```powershell
npm run build
```

O conjunto automatizado atual tem testes unitários para o limite, endpoint de saúde e validação de uploads; não precisa de MySQL. Ainda não existe uma suite de integração/end-to-end para os fluxos SQL/email; estes exigem MySQL e SMTP preparados.

## Limitações da demo

- A sessão fica em `localStorage` para sobreviver a reloads e é revalidada em `/auth/me`; XSS pode expor tokens, por isso em produção deve migrar para cookie `HttpOnly`, `Secure` e `SameSite`.
- Os uploads são locais ao servidor; não há armazenamento externo, processamento/redimensionamento ou backup automático.
- A ativação do upgrade é manual; não existe pagamento.
- Recuperação de senha e convites de equipa dependem do SMTP e da tabela `password_reset_tokens`; `pending_registrations` é uma tabela legada não utilizada pela aplicação.
- A limitação básica de login mantém contadores em memória e não substitui proteção de produção distribuída.
- Não há refresh token, auditoria administrativa ou política de retenção; a recuperação depende da disponibilidade e dos limites SMTP do alojamento.
- Não foi possível validar operações contra MySQL neste ambiente se o serviço/cliente não estiver instalado e ativo.

## Antes de produção

Adicionar cookies HttpOnly/SameSite e rotação/renovação de tokens, rate limiting distribuído, processamento/redimensionamento de imagens, backups, auditoria, monitorização própria, testes de integração em MySQL e revisão de segurança. Definir preços reais e processo de pagamento antes de ativar planos pagos comercialmente.
