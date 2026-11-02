<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { MailPlus, Trash2, Users } from '@lucide/vue'
import { api, send } from '../services/api'
import { feedback } from '../services/feedback'

interface Staff { id: number; name: string; email: string; created_at: string; can_view_dashboard: boolean; can_manage_menus: boolean; can_manage_orders: boolean; can_view_reports: boolean }
const staff = ref<Staff[]>([])
const email = ref('')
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
async function invite() {
  busy.value = true
  error.value = ''
  try {
    const result = await send<{ message: string }>('/auth/staff/invitations', 'POST', { email: email.value.trim() })
    email.value = ''
    void feedback.success('Convite enviado', result.message)
  } catch (cause) { error.value = (cause as Error).message }
  finally { busy.value = false }
}
async function remove(member: Staff) {
  if (!window.confirm(`Remover o acesso de ${member.name}?`)) return
  try { await send(`/auth/staff/${member.id}`, 'DELETE'); await load(); void feedback.success('Acesso removido') }
  catch (cause) { error.value = (cause as Error).message }
}
async function savePermissions(member: Staff) {
  savingId.value = member.id
  error.value = ''
  try {
    const permissions = await send<Omit<Staff, 'name' | 'email' | 'created_at'>>(`/auth/staff/${member.id}/permissions`, 'PATCH', {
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
    <div class="page-title-row"><div><span class="kicker">ACESSO AO RESTAURANTE</span><h1>Equipa</h1><p class="muted">Convida pessoas para acompanhar e gerir os pedidos.</p></div></div>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <form class="invite-row" @submit.prevent="invite"><div class="team-invite-heading"><span class="team-invite-icon"><MailPlus :size="17" /></span><div><b>Convidar funcionário</b><small>O convite chega por email e pode ser aceite com uma senha própria.</small></div></div><label>Email do funcionário<input v-model.trim="email" type="email" required maxlength="190" autocomplete="email" placeholder="nome@exemplo.com" /></label><button class="button primary" :disabled="busy"><MailPlus :size="16" /> {{ busy ? 'A enviar…' : 'Enviar convite' }}</button></form>
    <div class="section-heading"><div><span class="kicker">ACESSOS ATIVOS</span><h2>Funcionários</h2></div><span class="status-pill active">{{ staff.length }}</span></div>
    <div v-if="loading" class="loading-state">A carregar equipa…</div>
    <div v-else-if="!staff.length" class="empty-state compact-empty"><span class="empty-mark"><Users :size="20" /></span><h3>A equipa ainda está vazia.</h3><p>Envia um convite para dar acesso à gestão de pedidos.</p></div>
    <div v-else class="staff-list"><article v-for="member in staff" :key="member.id" class="staff-row staff-permission-row"><div class="staff-identity"><span class="staff-avatar">{{ member.name.slice(0, 1).toUpperCase() }}</span><div><b>{{ member.name }}</b><small>{{ member.email }}</small></div></div><div class="staff-permissions"><label><input v-model="member.can_view_dashboard" type="checkbox" :disabled="savingId === member.id" @change="savePermissions(member)" /> Visão geral</label><label><input v-model="member.can_manage_menus" type="checkbox" :disabled="savingId === member.id" @change="savePermissions(member)" /> Menus</label><label><input v-model="member.can_manage_orders" type="checkbox" :disabled="savingId === member.id" @change="savePermissions(member)" /> Pedidos</label><label><input v-model="member.can_view_reports" type="checkbox" :disabled="savingId === member.id" @change="savePermissions(member)" /> Relatórios</label></div><button class="icon-button danger-hover" :aria-label="`Remover ${member.name}`" title="Remover acesso" @click="remove(member)"><Trash2 :size="16" /></button></article></div>
  </section>
</template>
