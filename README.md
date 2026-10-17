# Mesa Verde

SaaS de demonstração para criar, gerir e publicar cardápios digitais com URL público e QR Code. A API aplica isolamento por proprietário, autenticação e limites comerciais no servidor.

## Funcionalidades

- Registo e login de proprietários com senha bcrypt e token JWT.
- Subscrição Free automática e limite de 3 menus aplicado numa transação MySQL.
- Criação, edição, publicação e remoção de menus; gestão de categorias e produtos.
- Página pública mobile-first e QR Code gerado localmente, copiável, descarregável e imprimível.
- Solicitações de upgrade persistidas e painel ADMIN para gerir planos, utilizadores e decisões.
- SQL manual, sem ORM, e respostas de API em JSON.

## Stack

- Frontend: Vue 3, TypeScript, Vite, Vue Router, Fetch, CSS próprio, `qrcode` e Lucide.
- Backend: NestJS 11, TypeScript, `mysql2`, JWT, bcryptjs, class-validator e class-transformer.
- Base de dados: MySQL 8.0+ / InnoDB / utf8mb4.

## Requisitos

Node.js 20.19+ ou 22.12+ (LTS recomendado), npm e MySQL 8.0+. Não utiliza Docker.

## Pastas

- `frontend/`: aplicação Vue.
- `backend/`: API NestJS.
- `database/schema.sql`: fonte oficial da estrutura e planos iniciais.
- `docs/API.md`: endpoints e exemplos.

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

3. Edita `backend/.env` com os dados locais do MySQL. Define `JWT_SECRET` com pelo menos 32 caracteres e substitui a senha de exemplo do administrador. Não publiques estes ficheiros.

4. Instala e inicia a API:

   ```powershell
   Set-Location backend
   npm install
   npm run start:dev
   ```

   A API fica em `http://localhost:3000/api`. No arranque, se `ADMIN_NAME`, `ADMIN_EMAIL` e `ADMIN_PASSWORD` estiverem definidos, o administrador é criado apenas quando o email ainda não existe. Uma senha já existente nunca é redefinida.

5. Noutro terminal, instala e inicia o frontend:

   ```powershell
   Set-Location frontend
   npm install
   npm run dev
   ```

   Abre `http://localhost:5173`. Se a API ou frontend usarem outros endereços, atualiza `FRONTEND_URL`, `VITE_API_URL` e `VITE_PUBLIC_APP_URL`.

## Utilização

Cria uma conta de proprietário em “Criar conta”; o registo atribui sempre o papel OWNER e o plano Free. Cria menus em “Os meus menus”, adiciona categorias/produtos e publica o menu. O QR Code inclui o endereço frontend configurado (`VITE_PUBLIC_APP_URL`), não o endereço da API. A publicação é necessária para que o endpoint público devolva o cardápio.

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

O conjunto automatizado atual tem testes unitários para o limite e endpoint de saúde e não precisa de MySQL. Ainda não existe uma suite de integração/end-to-end para os fluxos SQL; validar autenticação e persistência exige iniciar a aplicação com MySQL e o schema preparados.

## Limitações da demo

- O JWT fica apenas em memória no frontend; atualizar a página termina a sessão.
- As imagens são URLs fornecidos pelo proprietário; não existe upload.
- A ativação do upgrade é manual; não existe pagamento.
- A limitação básica de login mantém contadores em memória e não substitui proteção de produção distribuída.
- Não há recuperação de senha, refresh token, auditoria administrativa ou política de retenção.
- Não foi possível validar operações contra MySQL neste ambiente se o serviço/cliente não estiver instalado e ativo.

## Antes de produção

Adicionar cookies HttpOnly/SameSite e rotação/renovação de tokens, rate limiting distribuído, verificação de URLs de imagens, armazenamento de ficheiros controlado, auditoria, backups, monitorização própria, testes de integração em MySQL e revisão de segurança. Definir preços reais e processo de pagamento antes de ativar planos pagos comercialmente.
