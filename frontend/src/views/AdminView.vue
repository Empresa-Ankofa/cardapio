<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowRight, Check, ClipboardList, Copy, FileText, Plus, Search, ShieldCheck, Tags, Users, X } from '@lucide/vue'
import { api, apiFile, send } from '../services/api'
import { feedback } from '../services/feedback'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import type { Plan, UpgradeRequest, User } from '../types'
type AdminUpgradeRequest = UpgradeRequest & { owner_name: string; email: string; payment_method_label?: string | null; has_proof?: boolean }
const props = defineProps<{ section?: 'users' | 'plans' | 'requests' }>()
const confirmDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
const metrics = ref<Record<string, number>>({})
const users = ref<(User & { plan: string; menu_count: number; created_at: string })[]>([])
const plans = ref<Plan[]>([])
const requests = ref<AdminUpgradeRequest[]>([])
const filter = ref('')
const busy = ref(false)
const error = ref('')
const note = ref('')
const showPlanForm = ref(false)
const showUserForm = ref(false)
const savingUser = ref(false)
const createdPassword = ref('')
const userForm = ref({ name: '', company_name: '', email: '' })
const editingPlanId = ref<number | null>(null)
const planForm = ref({ name: '', slug: '', description: '', price: 0, currency: 'AOA', max_menus: 3 as number | null, is_active: true })
const visibleUsers = computed(() => users.value.filter(user => `${user.name} ${user.email}`.toLowerCase().includes(filter.value.toLowerCase())))
const title = computed(() => props.section === 'users' ? 'Utilizadores' : props.section === 'plans' ? 'Planos comerciais' : props.section === 'requests' ? 'Solicitações de upgrade' : 'Visão geral')
const statusLabel: Record<string, string> = { PENDING: 'Pendente', APPROVED: 'Aprovado', REJECTED: 'Rejeitado', CANCELLED: 'Cancelado', ACTIVE: 'Ativo', BLOCKED: 'Bloqueado' }
async function load() {
  busy.value = true; error.value = ''
  try {
    if (!props.section) metrics.value = await api<Record<string, number>>('/admin/dashboard')
    if (props.section === 'users') users.value = await api('/admin/users')
    if (props.section === 'plans') plans.value = await api('/admin/plans')
    if (props.section === 'requests') requests.value = await api('/admin/requests')
  } catch (e) { error.value = (e as Error).message }
  finally { busy.value = false }
}
async function savePlan() {
  error.value = ''
  try {
    const data = { ...planForm.value, max_menus: planForm.value.max_menus || null, slug: planForm.value.slug || planForm.value.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') }
    if (editingPlanId.value) await send(`/admin/plans/${editingPlanId.value}`, 'PATCH', data)
    else await send('/admin/plans', 'POST', data)
    showPlanForm.value = false; editingPlanId.value = null; planForm.value = { name: '', slug: '', description: '', price: 0, currency: 'AOA', max_menus: 3, is_active: true }; await load()
  }
  catch (e) { error.value = (e as Error).message }
}
async function createOwner() {
  error.value = ''
  savingUser.value = true
  try {
    const result = await send<{ initial_password: string }>('/admin/users', 'POST', {
      name: userForm.value.name.trim(),
      company_name: userForm.value.company_name.trim(),
      email: userForm.value.email.trim(),
    })
    createdPassword.value = result.initial_password
    showUserForm.value = false
    userForm.value = { name: '', company_name: '', email: '' }
    note.value = 'Conta criada imediatamente. Entrega a senha temporária diretamente ao proprietário e pede-lhe para a alterar após entrar.'
    await load()
  } catch (e) { error.value = (e as Error).message }
  finally { savingUser.value = false }
}
async function copyInitialPassword() {
  try {
    await navigator.clipboard.writeText(createdPassword.value)
    void feedback.success('Senha copiada')
  } catch {
    void feedback.error('Não foi possível copiar', 'Seleciona e copia a senha manualmente.')
  }
}
function toggleUserForm() {
  showUserForm.value = !showUserForm.value
  if (showUserForm.value) {
    createdPassword.value = ''
    note.value = ''
  }
}
function newPlan() {
  editingPlanId.value = null
  planForm.value = { name: '', slug: '', description: '', price: 0, currency: 'AOA', max_menus: 3, is_active: true }
  showPlanForm.value = true
}
function editPlan(plan: Plan) {
  editingPlanId.value = plan.id
  planForm.value = { name: plan.name, slug: plan.slug, description: plan.description, price: Number(plan.price), currency: plan.currency, max_menus: plan.max_menus, is_active: Boolean(plan.is_active) }
  showPlanForm.value = true
}
async function togglePlan(plan: Plan) { try { await send(`/admin/plans/${plan.id}`, 'PATCH', { is_active: !plan.is_active }); await load() } catch (e) { error.value = (e as Error).message } }
async function toggleUser(user: User) {
  const status = user.status === 'BLOCKED' ? 'ACTIVE' : 'BLOCKED'
  if (!await confirmDialog.value?.open(`${status === 'BLOCKED' ? 'Bloquear' : 'Desbloquear'} utilizador?`, user.name, status === 'BLOCKED' ? 'Bloquear' : 'Desbloquear')) return
  try { await send(`/admin/users/${user.id}/status`, 'PATCH', { status }); await load() } catch (e) { error.value = (e as Error).message }
}
async function decide(item: AdminUpgradeRequest, status: 'APPROVED' | 'REJECTED') {
  const approval = status === 'APPROVED'
  const accepted = await confirmDialog.value?.open(
    approval ? 'Aprovar pedido de upgrade?' : 'Rejeitar pedido de upgrade?',
    approval ? 'O pedido será aprovado e o novo plano ativado automaticamente.' : `O pedido de ${item.owner_name} será rejeitado.`,
    approval ? 'Aprovar pedido' : 'Rejeitar pedido',
  )
  if (!accepted) return
  const admin_note = await feedback.note(approval ? 'Adicionar nota?' : 'Motivo da rejeição', approval ? 'Podes deixar uma mensagem para o proprietário.' : 'Explica ao proprietário por que motivo o pagamento foi rejeitado.', approval ? 'Nota opcional…' : 'Motivo obrigatório…')
  if (admin_note === null) return
  if (!approval && admin_note.trim().length < 3) { void feedback.error('Motivo obrigatório', 'Escreve um motivo com pelo menos 3 caracteres.'); return }
  try { await send(`/admin/requests/${item.id}`, 'PATCH', { status, admin_note }); note.value = `Solicitação ${status === 'APPROVED' ? 'aprovada' : 'rejeitada'}.`; await load() } catch (e) { error.value = (e as Error).message }
}
async function openUpgradeProof(item: AdminUpgradeRequest) {
  const popup = window.open('about:blank', '_blank')
  if (!popup) { void feedback.error('Janela bloqueada', 'Permite abrir uma nova aba para ver o comprovativo.'); return }
  try {
    const proof = await apiFile(`/admin/requests/${item.id}/proof`)
    popup.location.href = URL.createObjectURL(proof)
  } catch (e) { popup.close(); void feedback.error('Não foi possível abrir o comprovativo', (e as Error).message) }
}
onMounted(load)
watch(() => props.section, load)
</script>
<template>
  <section class="page-content admin-content">
    <div class="page-title-row"><div><span class="kicker">ÁREA ADMINISTRATIVA</span><h1>{{ title }}</h1><p class="muted">{{ props.section ? 'Gestão da plataforma Cardápio.' : 'Um olhar claro sobre a plataforma.' }}</p></div><button v-if="props.section === 'users'" class="button dark" @click="toggleUserForm"><Plus :size="17" /> Nova conta</button><button v-else-if="props.section === 'plans'" class="button dark" @click="showPlanForm ? showPlanForm = false : newPlan()"><Plus :size="17" /> Novo plano</button></div>
    <ConfirmDialog ref="confirmDialog" />
    <p v-if="error" class="form-error">{{ error }}</p><p v-if="note" class="form-success">{{ note }}</p><div v-if="createdPassword" class="form-success" role="status"><p><b>Senha temporária:</b> <code>{{ createdPassword }}</code></p><button class="button small outline" type="button" @click="copyInitialPassword"><Copy :size="15" /> Copiar senha</button><p class="muted">Não é enviada por email. Entrega-a diretamente e pede ao proprietário para a alterar em Perfil e empresa → Segurança.</p></div>
    <div v-if="!props.section" class="admin-metric-grid"><RouterLink to="/admin/users" class="admin-metric"><span><Users :size="18" /> UTILIZADORES</span><b>{{ metrics.users ?? '—' }}</b><small>Contas registadas</small></RouterLink><RouterLink to="/admin" class="admin-metric"><span><Tags :size="18" /> MENUS</span><b>{{ metrics.menus ?? '—' }}</b><small>{{ metrics.published_menus ?? '—' }} publicados</small></RouterLink><RouterLink to="/admin/requests" class="admin-metric"><span><ClipboardList :size="18" /> PEDIDOS PENDENTES</span><b>{{ metrics.pending_requests ?? '—' }}</b><small>Solicitações a analisar</small></RouterLink><RouterLink to="/admin/plans" class="admin-metric"><span><ShieldCheck :size="18" /> PLANOS ATIVOS</span><b>{{ metrics.active_plans ?? '—' }}</b><small>Disponíveis para pedidos</small></RouterLink><div class="admin-shortcuts"><RouterLink to="/admin/plans">Gerir planos <ArrowRight :size="15" /></RouterLink><RouterLink to="/admin/users">Ver utilizadores <ArrowRight :size="15" /></RouterLink><RouterLink to="/admin/requests">Analisar pedidos <ArrowRight :size="15" /></RouterLink></div></div>
    <template v-if="props.section === 'users'"><form v-if="showUserForm" class="editor-panel plan-editor" @submit.prevent="createOwner"><div class="panel-heading"><div><span class="kicker">NOVA CONTA DE RESTAURANTE</span><h2>Criar proprietário</h2></div><button type="button" class="icon-button" aria-label="Fechar" @click="showUserForm = false"><X :size="18" /></button></div><div class="menu-form"><label>Nome do proprietário<input v-model.trim="userForm.name" required minlength="2" maxlength="120" autocomplete="name" /></label><label>Email de acesso<input v-model.trim="userForm.email" type="email" required maxlength="190" autocomplete="email" /></label><label>Nome do restaurante<input v-model.trim="userForm.company_name" required minlength="2" maxlength="160" autocomplete="organization" /></label><p class="muted wide">A conta fica ativa imediatamente. Uma senha temporária será gerada para entrega direta ao proprietário; nenhum email de convite ou confirmação será enviado.</p><div class="form-actions wide"><button class="button primary" :disabled="savingUser">{{ savingUser ? 'A criar conta…' : 'Criar conta' }}</button><button type="button" class="button quiet" @click="showUserForm = false">Cancelar</button></div></div></form><div class="table-tools"><label class="search-box"><Search :size="16" /><input v-model="filter" placeholder="Pesquisar nome ou email" /></label><span class="muted">{{ visibleUsers.length }} contas</span></div><div class="table-wrap"><table><thead><tr><th>UTILIZADOR</th><th>PLANO</th><th>MENUS</th><th>ESTADO</th><th>REGISTO</th><th></th></tr></thead><tbody><tr v-for="user in visibleUsers" :key="user.id"><td><b>{{ user.name }}</b><small>{{ user.email }}</small></td><td>{{ user.plan ?? '—' }}</td><td>{{ user.menu_count ?? 0 }}</td><td><span class="status-pill" :class="user.status?.toLowerCase()">{{ statusLabel[user.status ?? 'ACTIVE'] }}</span></td><td>{{ new Date(user.created_at).toLocaleDateString('pt-PT') }}</td><td><button v-if="user.role === 'OWNER' || user.role === 'MANAGER'" class="button tiny-button" @click="toggleUser(user)">{{ user.status === 'BLOCKED' ? 'Desbloquear' : 'Bloquear' }}</button></td></tr></tbody></table><p v-if="!visibleUsers.length" class="table-empty">Nenhum utilizador encontrado.</p></div></template>
    <template v-if="props.section === 'plans'"><form v-if="showPlanForm" class="editor-panel plan-editor" @submit.prevent="savePlan"><div class="panel-heading"><div><span class="kicker">{{ editingPlanId ? 'EDITAR PLANO' : 'NOVO PLANO' }}</span><h2>Configurar oferta</h2></div><button type="button" class="icon-button" aria-label="Fechar" @click="showPlanForm = false; editingPlanId = null"><X :size="18" /></button></div><div class="menu-form"><label>Nome<input v-model.trim="planForm.name" required maxlength="100" /></label><label>Slug<input v-model.trim="planForm.slug" maxlength="80" placeholder="starter-plus" /></label><label>Preço<input v-model.number="planForm.price" type="number" min="0" step="0.01" required /></label><label>Moeda<input v-model.trim="planForm.currency" maxlength="3" required /></label><label>Limite de menus<input v-model.number="planForm.max_menus" type="number" min="1" placeholder="Ilimitado" /></label><label class="check-label"><input v-model="planForm.is_active" type="checkbox" /> Ativo</label><label class="wide">Descrição<input v-model.trim="planForm.description" maxlength="500" /></label><div class="form-actions wide"><button class="button primary">{{ editingPlanId ? 'Guardar alterações' : 'Criar plano' }}</button><button type="button" class="button quiet" @click="showPlanForm = false; editingPlanId = null">Cancelar</button></div></div></form><div class="table-wrap"><table><thead><tr><th>PLANO</th><th>PREÇO</th><th>LIMITE</th><th>SUBSCRIÇÕES</th><th>ESTADO</th><th></th></tr></thead><tbody><tr v-for="plan in plans" :key="plan.id"><td><b>{{ plan.name }}</b><small>{{ plan.description }}</small></td><td>{{ Number(plan.price).toLocaleString('pt-AO') }} {{ plan.currency }}</td><td>{{ plan.max_menus ?? 'Ilimitado' }}</td><td>{{ plan.subscriptions ?? 0 }}</td><td><span class="status-pill" :class="plan.is_active ? 'published' : 'draft'">{{ plan.is_active ? 'Ativo' : 'Inativo' }}</span></td><td><button class="button tiny-button" @click="editPlan(plan)">Editar</button> <button class="button tiny-button" @click="togglePlan(plan)">{{ plan.is_active ? 'Desativar' : 'Ativar' }}</button></td></tr></tbody></table></div></template>
    <template v-if="props.section === 'requests'">
      <div class="demo-warning"><ShieldCheck :size="18" /><span>Confirma o comprovativo antes de aprovar. A aprovação ativa automaticamente o plano.</span></div>
      <div class="table-wrap"><table><thead><tr><th>PROPRIETÁRIO</th><th>PLANO ATUAL</th><th>PLANO PEDIDO</th><th>PAGAMENTO</th><th>COMPROVATIVO</th><th>DATA</th><th>ESTADO</th><th>DECISÃO</th></tr></thead><tbody>
        <tr v-for="item in requests" :key="item.id"><td><b>{{ item.owner_name }}</b><small>{{ item.email }}</small></td><td>{{ item.current_plan }}</td><td><b>{{ item.requested_plan }}</b><small>{{ Number(item.price).toLocaleString('pt-AO') }} {{ item.currency }}</small></td><td>{{ item.payment_method_label || 'Registo antigo' }}</td><td><button v-if="item.has_proof" class="button tiny-button" @click="openUpgradeProof(item)"><FileText :size="14" /> Ver comprovativo</button><span v-else class="muted">Sem comprovativo</span></td><td>{{ new Date(item.created_at).toLocaleDateString('pt-PT') }}</td><td><span class="status-pill" :class="item.status.toLowerCase()">{{ statusLabel[item.status] }}</span></td><td v-if="item.status === 'PENDING'" class="decision-buttons"><button class="button approve-button" title="Aprovar" @click="decide(item, 'APPROVED')"><Check :size="15" /> Aprovar</button><button class="button reject-button" title="Rejeitar" @click="decide(item, 'REJECTED')"><X :size="15" /> Rejeitar</button></td><td v-else class="muted">Resolvida</td></tr>
      </tbody></table><p v-if="!requests.length" class="table-empty">Não há solicitações para analisar.</p></div>
    </template>
  </section>
</template>
