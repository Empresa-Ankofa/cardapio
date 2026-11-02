# API REST

Prefixo local: `http://localhost:3000/api`. Sucesso usa `{ "data": ... }`; erros usam `{ "statusCode", "code", "message" }`. Endpoints protegidos recebem `Authorization: Bearer <accessToken>`. A criação de contas OWNER está reservada à administração da plataforma.

- `GET /` — verificação simples de saúde; responde `{ "data": { "status": "ok" } }`.

## Autenticação

- `POST /auth/login` — `{ "email": "ana@example.com", "password": "..." }`; devolve `{ "data": { "user", "accessToken" } }`.
- `POST /auth/logout` — autenticado; regista o fim da sessão.
- `GET /auth/me` — identidade autenticada, sem hash de senha.
- `PATCH /auth/profile` — atualização parcial: aceita `company_name`, `offers_delivery` e, opcionalmente, `payment_methods` numa única transação; apenas OWNER pode alterar estas definições.
- `GET /auth/payment-methods` — lista métodos de pagamento do restaurante; apenas OWNER.
- `POST /auth/staff/invitations` — `{ "email": "funcionario@example.com" }`; apenas OWNER envia um convite válido por 48 horas.
- `POST /auth/staff/accept` — `{ "token": "...", "name": "...", "password": "..." }`; aceita o convite e cria uma sessão STAFF ligada ao dono.
- `GET /auth/staff`, `DELETE /auth/staff/:id` — lista e remove funcionários; apenas OWNER.
- `PATCH /auth/staff/:id/permissions` — atualiza `can_view_dashboard`, `can_manage_menus`, `can_manage_orders` e `can_view_reports`; apenas OWNER e pelo menos uma permissão deve permanecer ativa.
- `POST /auth/admin/staff/invitations` — `{ "email": "membro@example.com", "permissions": ["requests"] }`; apenas ADMIN principal, envia convite válido por 48 horas.
- `POST /auth/admin/staff/accept` — `{ "token": "...", "name": "...", "password": "..." }`; cria conta `PLATFORM_STAFF` com permissões do convite.
- `GET /auth/admin/staff`, `PATCH /auth/admin/staff/:id/permissions`, `DELETE /auth/admin/staff/:id` — gerir membros da plataforma; apenas ADMIN principal.
- `POST /auth/change-password` — `{ "current_password": "senha-atual", "new_password": "nova-senha" }`; exige sessão autenticada e senha atual correta. Novas senhas aceitam no mínimo 4 caracteres.
- `POST /auth/forgot-password` — `{ "email": "ana@example.com" }`; sempre devolve uma resposta genérica para não revelar se a conta existe. Se a conta estiver ativa e SMTP estiver configurado, envia um link válido por 20 minutos.
- `POST /auth/reset-password` — `{ "token": "<token-do-link>", "password": "nova-senha" }`; usa o token uma vez, aceita no mínimo 4 caracteres e invalida os outros links dessa conta.

`GET /public/contact` devolve os contactos configurados em `PLATFORM_WHATSAPP_NUMBER` e `PLATFORM_CONTACT_EMAIL`. O pedido público de criação de conta não cria utilizadores; a interface apresenta esses contactos. A recuperação de senha continua a enviar um link por SMTP, e a resposta não revela se o email existe.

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
- `POST /requests` — `multipart/form-data` com `plan_id`, `payment_method_id`, `proof` (PDF/PNG/JPEG/WebP até 10 MB) e `message` opcional; regista PENDING e mantém o plano atual até decisão do admin.
- `PATCH /requests/:id/cancel` — cancela solicitação pendente própria.
- `GET /public/contact` — contactos da plataforma para pedidos de upgrade: `{ "data": { "whatsapp": "244...", "email": "..." } }`.

## Administração

O ADMIN principal tem acesso total. `PLATFORM_STAFF` acede apenas às telas atribuídas (`users`, `plans`, `requests`, `reports`, `activity`); a equipa administrativa só pode ser gerida pelo ADMIN principal.

- `GET /admin/dashboard`, `GET /admin/users`.
- `POST /admin/users` — apenas ADMIN ou PLATFORM_STAFF com permissão `users`; recebe `{ "name", "company_name", "email", "password" }`, cria uma conta OWNER ativa com perfil de restaurante e subscrição Free numa transação, sem email de confirmação. A senha deve ter pelo menos 4 caracteres e nunca é devolvida na resposta.
- `PATCH /admin/users/:id/status` — `{ "status": "BLOCKED" }` ou ACTIVE; bloqueio próprio e do último administrador são recusados.
- `GET /admin/plans`, `POST /admin/plans`, `PATCH /admin/plans/:id`.
- `GET /admin/payment-methods`, `PATCH /admin/payment-methods` — configurar métodos de recebimento para upgrades.
- `GET /admin/requests`, `GET /admin/requests/:id/proof` — listar upgrades e abrir comprovativos privados.
- `PATCH /admin/requests/:id` — `{ "status": "APPROVED" }` ou `{ "status": "REJECTED", "admin_note": "Motivo obrigatório" }`. Rejeição exige motivo; aprovação valida a solicitação e ativa automaticamente o plano.
- `GET /admin/reports?period=day|month|year&date=AAAA-MM-DD` — contas, menus, pedidos, receita dos restaurantes, upgrades aprovados, interações e atividade da equipa.
- `GET /admin/audit-logs` — histórico paginado, ADMIN ou PLATFORM_STAFF com permissão `activity`. Aceita `page`, `pageSize`, `search`, `action`, `outcome`, `role` (`ADMIN`, `PLATFORM_STAFF`, `OWNER` ou `STAFF`), `from` e `to`; devolve eventos mais recentes primeiro e ações disponíveis para filtrar.

Pedidos repetidos/resolvidos e pedidos feitos por um ADMIN para a sua própria conta são recusados. O comprovativo do upgrade é privado e a nota de rejeição é devolvida ao proprietário.

Pedidos `POST`, `PUT`, `PATCH` e `DELETE` são registados automaticamente, incluindo falhas, com ator, rota, alvo, resultado, IP e detalhes filtrados. Login e logout também entram no histórico. A abertura de comprovativos de pedidos é registada; outras leituras `GET` não são. Senhas, tokens, emails em payloads, dados de pagamento, dados do cliente e detalhes de comprovativos são removidos dos detalhes do evento. A gravação ocorre numa fila de background e não é aguardada pela resposta da API.

## Menu público

- `GET /public/menus/:slug` — sem token. Só devolve menus publicados de proprietários ativos; inclui categorias, produtos, contactos, imagens, moeda, disponibilidade de entrega, `accepts_cash`, métodos públicos de transferência e nomes/slugs dos menus publicados do mesmo restaurante, sem email ou outros dados privados.
- `POST /public/menus/:slug/orders` — `multipart/form-data`: `customer_name`, `customer_phone`, `fulfillment` (`PICKUP`, `DELIVERY` ou `DINE_IN`), `payment_type` (`TRANSFER`, `CASH` ou `POSTPAID`), `table_reference` para consumo no restaurante, `delivery_address` quando aplicável e `items` como JSON `[{"id":1,"quantity":2}]`. `TRANSFER` exige `payment_method_id` e `proof` PDF/PNG/JPEG/WebP até 10 MB; `CASH` só é aceite se o restaurante tiver ativado `accepts_cash`; `POSTPAID` só é aceite para `DINE_IN` quando `accepts_postpaid` estiver ativo. Cash e pós-pago não enviam comprovativo.
- `GET /public/orders/:token` — acompanha o pedido sem autenticação usando o token secreto; não expõe telefone, morada nem comprovativo.
- `GET /orders?status=PENDING` — lista pedidos do restaurante para OWNER ou STAFF, incluindo estado do pagamento e funcionário que o registou. Usa `payment_status=UNPAID` para ver pedidos ainda não pagos.
- `GET /orders/:id/proof` — abre o comprovativo privado de uma transferência para OWNER/STAFF da empresa correspondente.
- `PATCH /orders/:id/payment` — `{ "method": "CASH" | "CARD" | "TRANSFER" | "OTHER" }`; regista que o dinheiro foi recebido, a forma real, a hora e o funcionário autenticado. Não aceita pedido pendente, rejeitado, cancelado ou já pago.
- `PATCH /orders/:id/status` — `{ "status": "APPROVED" }`, `REJECTED` exige `rejection_reason`; valida as transições de estado no servidor.
- `GET /reports?period=day|month|year&date=AAAA-MM-DD` — OWNER ou STAFF com `can_view_reports`; devolve contagem por estado, receita apenas de pagamentos recebidos, evolução, produtos pagos e resumo por tipo de pedido e forma de pagamento.
- `GET /reports/staff-activity?period=day|month|year&date=AAAA-MM-DD&employee_id=ID|all` — OWNER pode consultar toda a equipa ou um funcionário; STAFF consulta sempre apenas a própria atividade e recebe 403 se tentar indicar outro ID. O histórico inclui ações registradas em `audit_logs`, sem detalhes pessoais do cliente.

As páginas de relatório podem ser impressas ou guardadas como PDF pelo navegador; a impressão inclui logótipo/nome do restaurante, tipo e período do relatório, data/hora de impressão e nome do utilizador que imprimiu.

O código aleatório de quatro caracteres é uma referência para o balcão, não uma credencial. O token aleatório longo do link é a autorização para consultar o pedido. Os comprovativos nunca são servidos pela pasta pública `/uploads`.

## Erros principais

- `400`: DTO inválido, plano indisponível ou operação inválida.
- `401`: token ausente, inválido/expirado ou conta bloqueada.
- `403`: papel insuficiente ou limite do plano atingido.
- `404`: recurso/menu público inexistente ou não publicado.
- `409`: email/slug duplicado, pedido duplicado/resolvido ou estado desatualizado.
- `500`: erro interno sem detalhe de SQL.
