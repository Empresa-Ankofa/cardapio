<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Activity, ChevronLeft, ChevronRight, Eye, RefreshCw, Search, X } from '@lucide/vue'
import { api } from '../services/api'

interface AuditEntry {
  id: number
  actor_user_id: number | null
  actor_name: string | null
  actor_email: string | null
  actor_role: string | null
  action: string
  method: string
  route: string
  entity_type: string
  entity_id: string | null
  outcome: 'SUCCESS' | 'FAILURE'
  http_status: number
  ip_address: string | null
  user_agent: string | null
  details: unknown
  created_at: string
}
interface AuditResponse { items: AuditEntry[]; total: number; page: number; pageSize: number; actions: string[] }

const entries = ref<AuditEntry[]>([])
const actions = ref<string[]>([])
const selectedEntry = ref<AuditEntry | null>(null)
const search = ref('')
const action = ref('')
const outcome = ref('')
const role = ref('')
const fromDate = ref('')
const toDate = ref('')
const page = ref(1)
const pageSize = 25
const total = ref(0)
const busy = ref(false)
const error = ref('')
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))
const rangeStart = computed(() => total.value ? (page.value - 1) * pageSize + 1 : 0)
const rangeEnd = computed(() => Math.min(page.value * pageSize, total.value))

const actionNames: Record<string, string> = {
  'POST /auth/login': 'Início de sessão',
  'POST /auth/logout': 'Fim de sessão',
  'POST /auth/register': 'Pedido de criação de conta',
  'POST /auth/register/verify': 'Conta confirmada',
  'POST /auth/register/resend': 'Reenvio de confirmação',
  'POST /auth/change-password': 'Palavra-passe alterada',
  'POST /auth/forgot-password': 'Recuperação de palavra-passe',
  'POST /auth/reset-password': 'Palavra-passe redefinida',
  'PATCH /auth/profile': 'Perfil atualizado',
  'POST /auth/staff/invitations': 'Convite de funcionário enviado',
  'POST /auth/staff/accept': 'Convite de funcionário aceite',
  'DELETE /auth/staff/:id': 'Acesso de funcionário removido',
  'POST /auth/admin/staff/invitations': 'Convite administrativo enviado',
  'POST /auth/admin/staff/accept': 'Convite administrativo aceite',
  'PATCH /auth/admin/staff/:id/permissions': 'Permissões administrativas alteradas',
  'DELETE /auth/admin/staff/:id': 'Acesso administrativo removido',
  'POST /public/menus/:slug/orders': 'Pedido criado',
  'PATCH /orders/:id/status': 'Estado do pedido alterado',
  'POST /menus': 'Menu criado',
  'PATCH /menus/:id': 'Menu atualizado',
  'DELETE /menus/:id': 'Menu eliminado',
  'PATCH /menus/:id/publish': 'Estado do menu alterado',
  'POST /menus/:menuId/categories': 'Categoria criada',
  'PATCH /categories/:id': 'Categoria atualizada',
  'DELETE /categories/:id': 'Categoria eliminada',
  'POST /menus/:menuId/items': 'Produto criado',
  'PATCH /items/:id': 'Produto atualizado',
  'DELETE /items/:id': 'Produto eliminado',
  'POST /requests': 'Pedido de upgrade criado',
  'PATCH /requests/:id/cancel': 'Pedido de upgrade cancelado',
  'PATCH /admin/users/:id/status': 'Estado de utilizador alterado',
  'POST /admin/plans': 'Plano criado',
  'PATCH /admin/plans/:id': 'Plano atualizado',
  'PATCH /admin/requests/:id': 'Pedido de upgrade decidido',
  'POST /uploads/menus/:menuId': 'Imagem de menu carregada',
  'POST /uploads/menus/:menuId/video': 'Vídeo de menu carregado',
  'POST /uploads/profile': 'Foto de perfil atualizada',
  'POST /uploads/company-logo': 'Logótipo da empresa atualizado',
}
const roleLabels: Record<string, string> = { ADMIN: 'Admin principal', PLATFORM_STAFF: 'Equipa da plataforma', OWNER: 'Proprietário', STAFF: 'Funcionário' }
const entityLabels: Record<string, string> = {
  account: 'Conta', category: 'Categoria', item: 'Produto', menu: 'Menu', order: 'Pedido', plan: 'Plano',
  profile: 'Perfil', request: 'Solicitação', upload: 'Ficheiro', user: 'Utilizador', system: 'Sistema',
}

function actionLabel(value: string) {
  if (actionNames[value]) return actionNames[value]
  const [method, ...routeParts] = value.split(' ')
  const route = routeParts.join(' ')
  const verb = method === 'POST' ? 'Criou' : method === 'DELETE' ? 'Eliminou' : method === 'PATCH' || method === 'PUT' ? 'Atualizou' : 'Acedeu a'
  const entity = route.includes('/orders') ? 'pedido' : route.includes('/menus') ? 'menu' : route.includes('/items') ? 'produto' : route.includes('/categories') ? 'categoria' : route.includes('/plans') ? 'plano' : route.includes('/requests') ? 'solicitação' : route.includes('/users') || route.includes('/auth/staff') ? 'utilizador' : route.includes('/uploads') ? 'ficheiro' : 'conta'
  return `${verb} ${entity}`
}

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' })
}

function formatDetails(value: unknown) {
  if (value == null || value === '') return 'Sem detalhes adicionais.'
  if (typeof value === 'string') {
    try { return JSON.stringify(JSON.parse(value), null, 2) }
    catch { return value }
  }
  return JSON.stringify(value, null, 2)
}

async function load() {
  busy.value = true
  error.value = ''
  const params = new URLSearchParams({ page: String(page.value), pageSize: String(pageSize) })
  if (search.value.trim()) params.set('search', search.value.trim())
  if (action.value) params.set('action', action.value)
  if (outcome.value) params.set('outcome', outcome.value)
  if (role.value) params.set('role', role.value)
  if (fromDate.value) params.set('from', fromDate.value)
  if (toDate.value) params.set('to', toDate.value)
  try {
    const result = await api<AuditResponse>(`/admin/audit-logs?${params}`)
    entries.value = result.items
    total.value = result.total
    actions.value = result.actions
  } catch (e) { error.value = (e as Error).message }
  finally { busy.value = false }
}

async function applyFilters() { page.value = 1; await load() }
async function clearFilters() {
  search.value = ''; action.value = ''; outcome.value = ''; role.value = ''; fromDate.value = ''; toDate.value = ''; page.value = 1
  await load()
}
async function changePage(nextPage: number) {
  if (nextPage < 1 || nextPage > pageCount.value || nextPage === page.value) return
  page.value = nextPage
  await load()
}

onMounted(load)
</script>

<template>
  <section class="page-content admin-content activity-page">
    <div class="page-title-row">
      <div><span class="kicker">AUDITORIA DA PLATAFORMA</span><h1>Atividade do sistema</h1><p class="muted">Ações de autenticação, gestão e alterações registadas.</p></div>
      <button class="button outline" :disabled="busy" @click="load"><RefreshCw :size="16" /> Atualizar</button>
    </div>
    <div class="activity-summary"><Activity :size="17" /><span><b>{{ total.toLocaleString('pt-PT') }}</b> eventos encontrados</span><span v-if="busy" class="muted">A atualizar…</span></div>
    <form class="activity-filters" @submit.prevent="applyFilters">
      <label class="search-box"><Search :size="16" /><input v-model.trim="search" placeholder="Pesquisar pessoa, ação ou detalhe" /></label>
      <label><span>Ação</span><select v-model="action"><option value="">Todas</option><option v-for="item in actions" :key="item" :value="item">{{ actionLabel(item) }}</option></select></label>
      <label><span>Resultado</span><select v-model="outcome"><option value="">Todos</option><option value="SUCCESS">Sucesso</option><option value="FAILURE">Falha</option></select></label>
      <label><span>Perfil</span><select v-model="role"><option value="">Todos</option><option value="ADMIN">Admin principal</option><option value="PLATFORM_STAFF">Equipa da plataforma</option><option value="OWNER">Proprietário</option><option value="STAFF">Funcionário</option></select></label>
      <label><span>De</span><input v-model="fromDate" type="date" /></label>
      <label><span>Até</span><input v-model="toDate" type="date" /></label>
      <div class="activity-filter-actions"><button class="button primary" :disabled="busy">Filtrar</button><button type="button" class="button quiet" :disabled="busy" @click="clearFilters">Limpar</button></div>
    </form>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <div class="table-wrap activity-table-wrap">
      <table>
        <thead><tr><th>DATA</th><th>QUEM</th><th>AÇÃO</th><th>ALVO</th><th>RESULTADO</th><th></th></tr></thead>
        <tbody>
          <tr v-for="entry in entries" :key="entry.id">
            <td>{{ formatDate(entry.created_at) }}</td>
            <td><b>{{ entry.actor_name || entry.actor_email || 'Visitante' }}</b><small>{{ entry.actor_email || roleLabels[entry.actor_role ?? ''] || 'Sem conta autenticada' }}</small></td>
            <td><b>{{ actionLabel(entry.action) }}</b><small>{{ entry.method }} · {{ entry.route }}</small></td>
            <td>{{ entityLabels[entry.entity_type] || entry.entity_type }}{{ entry.entity_id ? ` #${entry.entity_id}` : '' }}</td>
            <td><span class="status-pill" :class="entry.outcome === 'SUCCESS' ? 'published' : 'rejected'">{{ entry.outcome === 'SUCCESS' ? 'Sucesso' : 'Falha' }}</span><small>HTTP {{ entry.http_status }}</small></td>
            <td><button class="button tiny-button" :aria-label="`Ver detalhes do evento ${entry.id}`" @click="selectedEntry = entry"><Eye :size="14" /> Detalhes</button></td>
          </tr>
        </tbody>
      </table>
      <p v-if="!busy && !entries.length" class="table-empty">{{ error ? 'Não foi possível carregar os eventos.' : 'Não há eventos para estes filtros.' }}</p>
    </div>
    <div class="activity-pagination"><span>A mostrar {{ rangeStart }}–{{ rangeEnd }} de {{ total }}</span><div><button class="icon-button" aria-label="Página anterior" :disabled="busy || page <= 1" @click="changePage(page - 1)"><ChevronLeft :size="17" /></button><span>Página {{ page }} de {{ pageCount }}</span><button class="icon-button" aria-label="Página seguinte" :disabled="busy || page >= pageCount" @click="changePage(page + 1)"><ChevronRight :size="17" /></button></div></div>
    <Teleport to="body"><div v-if="selectedEntry" class="modal-backdrop" @click.self="selectedEntry = null"><section class="profile-dialog activity-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="activity-detail-title"><header class="activity-detail-heading"><div><span class="kicker">EVENTO #{{ selectedEntry.id }}</span><h2 id="activity-detail-title">{{ actionLabel(selectedEntry.action) }}</h2></div><button class="icon-button" aria-label="Fechar detalhes" @click="selectedEntry = null"><X :size="18" /></button></header><dl class="activity-detail-meta"><div><dt>Data</dt><dd>{{ formatDate(selectedEntry.created_at) }}</dd></div><div><dt>Responsável</dt><dd>{{ selectedEntry.actor_name || 'Visitante' }}<small>{{ selectedEntry.actor_email || 'Sem email associado' }}</small></dd></div><div><dt>Perfil</dt><dd>{{ roleLabels[selectedEntry.actor_role ?? ''] || 'Não autenticado' }}</dd></div><div><dt>Resultado</dt><dd>{{ selectedEntry.outcome === 'SUCCESS' ? 'Sucesso' : 'Falha' }} · HTTP {{ selectedEntry.http_status }}</dd></div><div><dt>Endereço IP</dt><dd>{{ selectedEntry.ip_address || 'Não disponível' }}</dd></div><div><dt>Alvo</dt><dd>{{ entityLabels[selectedEntry.entity_type] || selectedEntry.entity_type }}{{ selectedEntry.entity_id ? ` #${selectedEntry.entity_id}` : '' }}</dd></div><div class="activity-detail-route"><dt>Rota</dt><dd>{{ selectedEntry.method }} {{ selectedEntry.route }}</dd></div><div class="activity-detail-route"><dt>Navegador</dt><dd>{{ selectedEntry.user_agent || 'Não disponível' }}</dd></div></dl><h3>Detalhes da ação</h3><pre>{{ formatDetails(selectedEntry.details) }}</pre></section></div></Teleport>
  </section>
</template>