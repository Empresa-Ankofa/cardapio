# API REST

Prefixo local: `http://localhost:3000/api`. Sucesso usa `{ "data": ... }`; erros usam `{ "statusCode", "code", "message" }`. Endpoints protegidos recebem `Authorization: Bearer <accessToken>`. Registo público cria sempre OWNER.

- `GET /` — verificação simples de saúde; responde `{ "data": { "status": "ok" } }`.

## Autenticação

- `POST /auth/register` — `{ "name": "Ana", "company_name": "Restaurante da Ana", "email": "ana@example.com", "password": "senha-com-10-caracteres" }`; envia um código de confirmação. A conta ainda não é criada.
- `POST /auth/register/verify` — `{ "email": "ana@example.com", "code": "123456" }`; confirma o email e então cria a conta, o perfil comercial e o plano Free; devolve sessão JWT.
- `POST /auth/login` — `{ "email": "ana@example.com", "password": "..." }`; devolve `{ "data": { "user", "accessToken" } }`.
- `GET /auth/me` — identidade autenticada, sem hash de senha.
- `PATCH /auth/profile` — `{ "company_name": "Restaurante da Ana" }`; atualiza o nome comercial da conta autenticada.
- `POST /auth/forgot-password` — `{ "email": "ana@example.com" }`; sempre devolve uma resposta genérica para não revelar se a conta existe. Se a conta estiver ativa e SMTP estiver configurado, envia um link válido por 20 minutos.
- `POST /auth/reset-password` — `{ "token": "<token-do-link>", "password": "nova-senha-com-10-caracteres" }`; usa o token uma vez e invalida os outros links dessa conta.

O código de registo tem 6 dígitos, expira em 15 minutos e aceita até 5 tentativas. O email é enviado por SMTP configurado no ambiente do backend. A resposta do pedido de recuperação não revela se o email existe.

## Imagens

Os uploads usam `multipart/form-data` com o campo `file`; formatos aceites: PNG, JPEG e WebP, até 5 MB. O servidor confirma a assinatura real do ficheiro e gera um nome aleatório.

- `POST /uploads/menus/:menuId` — autenticado; valida que o menu pertence à conta e guarda em `companies/:userId/menus/:menuId`.
- `POST /uploads/company-logo` — guarda/substitui o logótipo comercial em `companies/:userId/brand`.
- `POST /uploads/profile` — guarda/substitui a foto em `users/:userId/profile`.

O endpoint público de menu devolve `company_name` e o logótipo comercial; se não houver logótipo de empresa, usa o logótipo definido no menu. A API serve os ficheiros sob `/uploads/`.

## Menus

- `GET /menus` — menus do proprietário atual; inclui `product_count`.
- `POST /menus` — `{ "name": "Menu principal", "slug": "menu-principal", "description": "..." }`.
- `GET /menus/:id`, `PATCH /menus/:id`, `DELETE /menus/:id`.
- `PATCH /menus/:id/publish` — `{ "is_published": true }`.
- `GET /menus/:menuId/categories`; `POST /menus/:menuId/categories` — `{ "name": "Pratos", "sort_order": 0 }`.
- `PATCH /categories/:id`, `DELETE /categories/:id`.
- `GET /menus/:menuId/items`; `POST /menus/:menuId/items` — `{ "name": "Calulu", "price": 3500, "category_id": 1, "is_available": true }`.
- `PATCH /items/:id`, `DELETE /items/:id`.

Todos os endpoints de gestão validam o proprietário no servidor. A criação de menu bloqueia a linha do proprietário e verifica subscrição/contagem dentro da mesma transação. Exceder o limite devolve `403 MENU_LIMIT_REACHED`.

## Planos e solicitações

- `GET /plans` — planos ativos.
- `GET /subscription` — plano e utilização do proprietário autenticado.
- `GET /requests` — solicitações próprias.
- `POST /requests` — `{ "plan_id": 2, "message": "..." }`; regista PENDING, sem pagamento/ativação.
- `PATCH /requests/:id/cancel` — cancela solicitação pendente própria.
- `GET /public/contact` — contactos da plataforma para pedidos de upgrade: `{ "data": { "whatsapp": "244...", "email": "..." } }`.

## Administração

Todos exigem ADMIN:

- `GET /admin/dashboard`, `GET /admin/users`.
- `PATCH /admin/users/:id/status` — `{ "status": "BLOCKED" }` ou ACTIVE; bloqueio próprio e do último administrador são recusados.
- `GET /admin/plans`, `POST /admin/plans`, `PATCH /admin/plans/:id`.
- `GET /admin/requests`.
- `PATCH /admin/requests/:id` — `{ "status": "APPROVED", "admin_note": "Ativação manual para demo" }` ou `REJECTED`. Aprovação revalida utilizador, estado atual da subscrição e atividade do plano dentro de transação.

A aprovação não comprova pagamento. Pedidos repetidos/resolvidos e pedidos feitos por um ADMIN para a sua própria conta são recusados.

## Menu público

- `GET /public/menus/:slug` — sem token. Só devolve menus publicados de proprietários ativos; inclui categorias, produtos, contactos, imagens e moeda, sem email ou dados privados.

## Erros principais

- `400`: DTO inválido, plano indisponível ou operação inválida.
- `401`: token ausente, inválido/expirado ou conta bloqueada.
- `403`: papel insuficiente ou limite do plano atingido.
- `404`: recurso/menu público inexistente ou não publicado.
- `409`: email/slug duplicado, pedido duplicado/resolvido ou estado desatualizado.
- `500`: erro interno sem detalhe de SQL.
