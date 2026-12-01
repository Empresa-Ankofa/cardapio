# Cardápio

SaaS para criar, gerir e publicar cardápios digitais com URL público e QR Code. A aplicação é **só frontend**: fala diretamente com o **Firebase** (Auth + Firestore) e guarda imagens, vídeos e comprovativos no **Cloudinary**. Não há servidor próprio.

## Funcionalidades

- Login com email/palavra-passe ou **Google** (Firebase Auth). As contas são criadas pela administração ou pelo dono do restaurante; uma conta Google desconhecida não entra.
- Recuperação de palavra-passe pelo email do Firebase.
- Subscrição Free automática com limite de menus por plano.
- Criação, edição, publicação e remoção de menus; gestão de categorias e produtos.
- Pedidos públicos com transferência + comprovativo, dinheiro na entrega/levantamento ou pós-pago no restaurante; acompanhamento do pedido por link.
- Equipa do restaurante (gerentes e funcionários com permissões) e equipa da plataforma (convite por email).
- Relatórios do restaurante, atividade da equipa, relatórios e auditoria da plataforma.
- Página pública mobile-first e QR Code gerado localmente.

## Stack

- Vue 3, TypeScript, Vite, Vue Router, CSS próprio, `qrcode` e Lucide.
- Firebase Auth + Cloud Firestore (SDK web modular).
- Cloudinary (upload *unsigned* a partir do browser).

## Estrutura

- `frontend/`: aplicação Vue.
- `frontend/src/services/api.ts`: ponto de entrada da camada de dados. As views chamam rotas como `api('/menus')`; o router em `frontend/src/services/firestore-api/` resolve cada rota no Firestore/Cloudinary.
- `firestore.rules`, `firestore.indexes.json`, `firebase.json`, `.firebaserc`: configuração do projeto Firebase `cardapio-af247`.
- `docs/GUIA-UTILIZADOR.md`: manual para proprietários, gerentes, funcionários e clientes.

## Configuração (uma vez)

1. **Firebase Console** (projeto `cardapio-af247`):
   - Authentication › Sign-in method: ativar **Email/Password** (incluindo *Email link*, usado nos convites) e **Google**.
   - Authentication › Settings › Authorized domains: adicionar o domínio de produção (ex.: `cardapio.ankofa.com`).
   - Authentication › Templates › Password reset › *Customize action URL*: `https://<domínio>/reset-password` (em local: `http://localhost:5173/reset-password`).
   - Firestore Database: criar a base de dados (modo produção).
2. **Cloudinary**: Settings › Upload › *Add upload preset* com **Signing mode: Unsigned**. Em Settings › Security, ativar *Allow delivery of PDF and ZIP files* (comprovativos em PDF).
3. Copiar `frontend/.env.example` para `frontend/.env` e preencher. `VITE_BOOTSTRAP_ADMIN_EMAIL` tem de ser igual ao email em `bootstrapAdminEmail()` no `firestore.rules`.
4. Publicar regras e índices:

   ```powershell
   npx firebase-tools login
   npx firebase-tools deploy --only firestore
   ```

## Desenvolvimento

```powershell
Set-Location frontend
npm install
npm run dev
```

Abre `http://localhost:5173`.

**Primeiro arranque:** entra com **Google** usando o email definido em `VITE_BOOTSTRAP_ADMIN_EMAIL` (o email tem de estar verificado, por isso uma conta criada na consola com palavra-passe não serve). Esse login cria o perfil ADMIN e os planos iniciais (Free, Starter, Pro). Depois, em `/admin/users`, crias os donos dos restaurantes; a senha temporária aparece no ecrã.

## Build e deploy

```powershell
Set-Location frontend
npm run build
```

O workflow `.github/workflows/deploy-cpanel.yml` faz o build e envia `frontend/dist` para o cPanel. Define em GitHub › Settings › Secrets and variables › Actions › **Variables**: `VITE_BOOTSTRAP_ADMIN_EMAIL`, `VITE_PLATFORM_WHATSAPP_NUMBER`, `VITE_PLATFORM_CONTACT_EMAIL`, `VITE_CLOUDINARY_CLOUD_NAME` e `VITE_CLOUDINARY_UPLOAD_PRESET`.

## Uso dos planos gratuitos (Firebase Spark + Cloudinary Free)

- **Imagens comprimidas no browser** antes do upload (máx. 1600 px, WebP) e servidas com `f_auto,q_auto`.
- **Imagens substituídas ou eliminadas são apagadas** do Cloudinary pela função `frontend/api/cloudinary-delete.js` (Vercel Serverless, gratuita). Na Vercel, define as variáveis `CLOUDINARY_API_KEY` e `CLOUDINARY_API_SECRET` (sem prefixo `VITE_`, nunca vão para o browser). Sem elas, a app funciona mas não apaga ficheiros antigos.
- **Menu público num único documento** (`public_menus/{slug}`), atualizado a cada edição: cada visita custa 2 leituras do Firestore, e o checkout usa o mesmo documento.
- **Atividade da plataforma**: lê os 500 eventos mais recentes, com cache de 1 minuto.

## Limitações desta fase (sem backend)

- A validação de negócio (preço dos pedidos, limites de planos, transições de estado) corre no browser; as regras do Firestore protegem o acesso por restaurante e por papel, mas não recalculam preços.
- Uploads Cloudinary *unsigned*: qualquer pessoa com o preset pode carregar ficheiros, e as imagens substituídas não são apagadas. Os comprovativos têm URL público difícil de adivinhar.
- Remover um funcionário marca o perfil como `REMOVED` (deixa de entrar), mas a conta de Auth continua a existir.
- Limite de pedidos públicos feito por browser, não por IP.

Próximo passo previsto: Cloud Functions (plano Blaze) para upload assinado, cálculo dos pedidos no servidor, custom claims e limpeza de contas.
