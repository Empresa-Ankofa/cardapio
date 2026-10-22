# API REST

Prefixo local: `http://localhost:3000/api`. Sucesso usa `{ "data": ... }`; erros usam `{ "statusCode", "code", "message" }`. Endpoints protegidos recebem `Authorization: Bearer <accessToken>`. Registo público cria sempre OWNER.

- `GET /` — verificação simples de saúde; responde `{ "data": { "status": "ok" } }`.

## Autenticação

- `POST /auth/register` — `{ "name": "Ana", "company_name": "Restaurante da Ana", "email": "ana@example.com", "password": "senha-com-10-caracteres" }`; envia um link de confirmação. A conta ainda não é criada.
- `POST /auth/register/verify` — `{ "token": "<token-do-link>" }`; confirma o email e então cria a conta, o perfil comercial e o plano Free; devolve sessão JWT.
- `POST /auth/register/resend` — `{ "email": "ana@example.com" }`; envia novamente o link para inscrições pendentes, com resposta genérica.
- `POST /auth/login` — `{ "email": "ana@example.com", "password": "..." }`; devolve `{ "data": { "user", "accessToken" } }`. Se a inscrição ainda estiver pendente e a palavra-passe estiver correta, envia um novo link e devolve `verificationRequired: true`.
- `POST /auth/logout` — autenticado; regista o fim da sessão.
- `GET /auth/me` — identidade autenticada, sem hash de senha.
- `PATCH /auth/profile` — `{ "company_name": "Restaurante da Ana" }`; atualiza o nome comercial da conta autenticada.
- `PATCH /auth/profile` — também aceita `offers_delivery` e `payment_instructions`; apenas OWNER pode alterar estas definições.
- `POST /auth/staff/invitations` — `{ "email": "funcionario@example.com" }`; apenas OWNER envia um convite válido por 48 horas.
- `POST /auth/staff/accept` — `{ "token": "...", "name": "...", "password": "..." }`; aceita o convite e cria uma sessão STAFF ligada ao dono.
- `GET /auth/staff`, `DELETE /auth/staff/:id` — lista e remove funcionários; apenas OWNER.
- `POST /auth/change-password` — `{ "current_password": "senha-atual", "new_password": "nova-senha-com-10-caracteres" }`; exige sessão autenticada e senha atual correta.
- `POST /auth/forgot-password` — `{ "email": "ana@example.com" }`; sempre devolve uma resposta genérica para não revelar se a conta existe. Se a conta estiver ativa e SMTP estiver configurado, envia um link válido por 20 minutos.
- `POST /auth/reset-password` — `{ "token": "<token-do-link>", "password": "nova-senha-com-10-caracteres" }`; usa o token uma vez e invalida os outros links dessa conta.

O link de confirmação expira em 24 horas e só pode ser utilizado uma vez. Um link expirado pode ser renovado ao iniciar sessão com os dados da inscrição pendente. O email é enviado por SMTP configurado no ambiente do backend. A resposta do pedido de recuperação não revela se o email existe.

## Imagens

Os uploads usam `multipart/form-data` com o campo `file`; formatos aceites: PNG, JPEG e WebP, até 5 MB. O servidor confirma a assinatura real do ficheiro e gera um nome aleatório.

- `POST /uploads/menus/:menuId/video` — autenticado; vídeo de apresentação MP4 ou WebM, até 12 MB. A interface aceita vídeos até 15 segundos; o menu público não pré-carrega o vídeo.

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
- `GET /admin/audit-logs` — histórico paginado, apenas ADMIN. Aceita `page`, `pageSize`, `search`, `action`, `outcome`, `role` (`ADMIN`, `OWNER` ou `STAFF`), `from` e `to`; devolve eventos mais recentes primeiro e ações disponíveis para filtrar.

A aprovação não comprova pagamento. Pedidos repetidos/resolvidos e pedidos feitos por um ADMIN para a sua própria conta são recusados.

Pedidos `POST`, `PUT`, `PATCH` e `DELETE` são registados automaticamente, incluindo falhas, com ator, rota, alvo, resultado, IP e detalhes filtrados. Login e logout também entram no histórico. A abertura de comprovativos de pedidos é registada; outras leituras `GET` não são. Senhas, tokens, emails em payloads, dados de pagamento, dados do cliente e detalhes de comprovativos são removidos dos detalhes do evento. A gravação ocorre numa fila de background e não é aguardada pela resposta da API.

## Menu público

- `GET /public/menus/:slug` — sem token. Só devolve menus publicados de proprietários ativos; inclui categorias, produtos, contactos, imagens, moeda, disponibilidade de entrega e instruções de transferência, sem email ou outros dados privados.
- `POST /public/menus/:slug/orders` — `multipart/form-data`: `customer_name`, `customer_phone`, `fulfillment` (`PICKUP` ou `DELIVERY`), `delivery_address` quando aplicável, `items` como JSON `[{"id":1,"quantity":2}]` e `proof` em PDF/PNG/JPEG/WebP até 10 MB. O servidor verifica preços e disponibilidade, guarda o comprovativo em área privada e devolve um código aleatório curto e um token secreto de acompanhamento. A moeda é guardada como fotografia do momento do pedido.
- `GET /public/orders/:token` — acompanha o pedido sem autenticação usando o token secreto; não expõe telefone, morada nem comprovativo.
- `GET /orders?status=PENDING` — lista pedidos do restaurante para OWNER ou STAFF.
- `GET /orders/:id/proof` — abre o comprovativo privado para OWNER/STAFF da empresa correspondente.
- `PATCH /orders/:id/status` — `{ "status": "APPROVED" }`, `REJECTED` exige `rejection_reason`; valida as transições de estado no servidor.

O código curto é uma referência para o balcão, não uma credencial. O token aleatório do link é a autorização para consultar o pedido. Os comprovativos nunca são servidos pela pasta pública `/uploads`.

## Erros principais

- `400`: DTO inválido, plano indisponível ou operação inválida.
- `401`: token ausente, inválido/expirado ou conta bloqueada.
- `403`: papel insuficiente ou limite do plano atingido.
- `404`: recurso/menu público inexistente ou não publicado.
- `409`: email/slug duplicado, pedido duplicado/resolvido ou estado desatualizado.
- `500`: erro interno sem detalhe de SQL.
