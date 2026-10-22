<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { MailPlus, Trash2, Users } from '@lucide/vue'
import { api, send } from '../services/api'
import { feedback } from '../services/feedback'

interface Staff { id: number; name: string; email: string; created_at: string }
const staff = ref<Staff[]>([])
const email = ref('')
const loading = ref(true)
const busy = ref(false)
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
onMounted(load)
</script>
<template>
  <section class="page-content">
    <div class="page-title-row"><div><span class="kicker">ACESSO AO RESTAURANTE</span><h1>Equipa</h1><p class="muted">Convida pessoas para acompanhar e gerir os pedidos.</p></div></div>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <form class="invite-row" @submit.prevent="invite"><label>Email do funcionário<input v-model.trim="email" type="email" required maxlength="190" autocomplete="email" placeholder="nome@exemplo.com" /></label><button class="button primary" :disabled="busy"><MailPlus :size="16" /> {{ busy ? 'A enviar…' : 'Enviar convite' }}</button></form>
    <div class="section-heading"><div><span class="kicker">ACESSOS ATIVOS</span><h2>Funcionários</h2></div><span class="status-pill active">{{ staff.length }}</span></div>
    <div v-if="loading" class="loading-state">A carregar equipa…</div>
    <div v-else-if="!staff.length" class="empty-state compact-empty"><span class="empty-mark"><Users :size="20" /></span><h3>A equipa ainda está vazia.</h3><p>Envia um convite para dar acesso à gestão de pedidos.</p></div>
    <div v-else class="staff-list"><article v-for="member in staff" :key="member.id" class="staff-row"><span class="staff-avatar">{{ member.name.slice(0, 1).toUpperCase() }}</span><div><b>{{ member.name }}</b><small>{{ member.email }}</small></div><button class="icon-button danger-hover" :aria-label="`Remover ${member.name}`" title="Remover acesso" @click="remove(member)"><Trash2 :size="16" /></button></article></div>
  </section>
</template>
