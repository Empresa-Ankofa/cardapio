<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Copy, Trash2, UserPlus, Users } from '@lucide/vue'
import { api, send } from '../services/api'
import { feedback } from '../services/feedback'

interface Staff { id: number; name: string; email: string; role: 'STAFF' | 'MANAGER'; created_at: string; can_view_dashboard: boolean; can_manage_menus: boolean; can_manage_orders: boolean; can_view_reports: boolean }
const staff = ref<Staff[]>([])
const name = ref('')
const email = ref('')
const role = ref<'STAFF' | 'MANAGER'>('STAFF')
const initialPassword = ref('')
const loading = ref(true)
const busy = ref(false)
const savingId = ref<number | null>(null)
const error = ref('')
async function load() {
  loading.value = true
  try { staff.value = await api<Staff[]>('/auth/staff'); error.value = '' }
  catch (cause) { error.value = (cause as Error).message }
  finally { loading.value = false }
}
async function createStaff() {
  busy.value = true
  error.value = ''
  try {
    const createdRole = role.value
    const result = await send<{ initial_password: string }>('/auth/staff', 'POST', { name: name.value.trim(), email: email.value.trim(), role: createdRole })
    initialPassword.value = result.initial_password
    name.value = ''
    email.value = ''
    role.value = 'STAFF'
    void feedback.success(createdRole === 'MANAGER' ? 'Gerente criado' : 'Funcionário criado', 'Entrega-lhe a senha temporária diretamente.')
    await load()
  } catch (cause) { error.value = (cause as Error).message }
  finally { busy.value = false }
}
async function copyInitialPassword() {
  try {
    await navigator.clipboard.writeText(initialPassword.value)
    void feedback.success('Senha copiada')
  } catch {
    void feedback.error('Não foi possível copiar', 'Seleciona e copia a senha manualmente.')
  }
}
async function remove(member: Staff) {
  if (!await feedback.confirm('Remover acesso', `Remover o acesso de ${member.name}?`, 'Remover')) return
  try { await send(`/auth/staff/${member.id}`, 'DELETE'); await load(); void feedback.success('Acesso removido') }
  catch (cause) { error.value = (cause as Error).message }
}
async function savePermissions(member: Staff) {
  savingId.value = member.id
  error.value = ''
  try {
    const permissions = await send<Omit<Staff, 'name' | 'email' | 'role' | 'created_at'>>(`/auth/staff/${member.id}/permissions`, 'PATCH', {
      can_view_dashboard: member.can_view_dashboard,
      can_manage_menus: member.can_manage_menus,
      can_manage_orders: member.can_manage_orders,
      can_view_reports: member.can_view_reports,
    })
    Object.assign(member, permissions)
    void feedback.success('Permissões atualizadas')
  } catch (cause) { error.value = (cause as Error).message; await load() }
  finally { savingId.value = null }
}
onMounted(load)
</script>
<template>
  <section class="page-content">
    <div class="page-title-row"><div><span class="kicker">ACESSO AO RESTAURANTE</span><h1>Equipa</h1><p class="muted">Cria acessos para as pessoas que vão gerir o restaurante.</p></div></div>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <form class="invite-row" @submit.prevent="createStaff"><div class="team-invite-heading"><span class="team-invite-icon"><UserPlus :size="17" /></span><div><b>Adicionar acesso</b><small>A conta fica ativa imediatamente. A senha temporária é entregue diretamente.</small></div></div><label><span>Nome completo</span><input v-model.trim="name" required minlength="2" maxlength="120" autocomplete="name" placeholder="Introduz o nome completo" /></label><label><span>Email</span><input v-model.trim="email" type="email" required maxlength="190" autocomplete="email" placeholder="nome@exemplo.com" /></label><label><span>Perfil</span><select v-model="role"><option value="STAFF">Funcionário</option><option value="MANAGER">Gerente</option></select></label><button class="button primary" :disabled="busy"><UserPlus :size="16" /> {{ busy ? 'A criar…' : 'Criar acesso' }}</button></form>
    <div v-if="initialPassword" class="form-success" role="status"><p><b>Senha temporária:</b> <code>{{ initialPassword }}</code></p><button class="button small outline" type="button" @click="copyInitialPassword"><Copy :size="15" /> Copiar senha</button><p class="muted">Não é enviada por email. Entrega-a ao funcionário e pede-lhe para a alterar após entrar em Perfil e empresa → Segurança.</p></div>
    <div class="section-heading"><div><span class="kicker">ACESSOS ATIVOS</span><h2>Funcionários</h2></div><span class="status-pill active">{{ staff.length }}</span></div>
    <div v-if="loading" class="loading-state">A carregar equipa…</div>
    <div v-else-if="!staff.length" class="empty-state compact-empty"><span class="empty-mark"><Users :size="20" /></span><h3>A equipa ainda está vazia.</h3><p>Cria o primeiro acesso para dar permissão de gestão a um funcionário.</p></div>
    <div v-else class="staff-list"><article v-for="member in staff" :key="member.id" class="staff-row staff-permission-row"><div class="staff-identity"><span class="staff-avatar">{{ member.name.slice(0, 1).toUpperCase() }}</span><div><b>{{ member.name }}</b><small>{{ member.email }} · {{ member.role === 'MANAGER' ? 'Gerente' : 'Funcionário' }}</small></div></div><div v-if="member.role === 'STAFF'" class="staff-permissions"><label><input v-model="member.can_view_dashboard" type="checkbox" :disabled="savingId === member.id" @change="savePermissions(member)" /> Visão geral</label><label><input v-model="member.can_manage_menus" type="checkbox" :disabled="savingId === member.id" @change="savePermissions(member)" /> Menus</label><label><input v-model="member.can_manage_orders" type="checkbox" :disabled="savingId === member.id" @change="savePermissions(member)" /> Pedidos</label><label><input v-model="member.can_view_reports" type="checkbox" :disabled="savingId === member.id" @change="savePermissions(member)" /> Relatórios</label></div><span v-else class="muted">Acesso completo ao restaurante</span><button class="icon-button danger-hover" :aria-label="`Remover ${member.name}`" title="Remover acesso" @click="remove(member)"><Trash2 :size="16" /></button></article></div>
  </section>
</template>
