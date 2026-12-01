<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { MailPlus, ShieldCheck, Trash2, Users } from '@lucide/vue'
import { api, send } from '../services/api'
import { feedback } from '../services/feedback'

const permissionOptions = [
  { id: 'reports', label: 'Painel e relatórios' },
  { id: 'requests', label: 'Rever upgrades e pagamentos' },
  { id: 'plans', label: 'Planos e métodos de pagamento' },
  { id: 'users', label: 'Utilizadores' },
  { id: 'activity', label: 'Atividade e auditoria' },
]
interface PlatformMember { id: number; name: string; email: string; created_at: string; admin_permissions: string[] }
const members = ref<PlatformMember[]>([])
const email = ref('')
const invitationPermissions = ref<string[]>(['requests'])
const loading = ref(true)
const sending = ref(false)
const savingId = ref<number | null>(null)
const error = ref('')
async function load() {
  loading.value = true
  try { members.value = await api<PlatformMember[]>('/auth/admin/staff'); error.value = '' }
  catch (cause) { error.value = (cause as Error).message }
  finally { loading.value = false }
}
async function invite() {
  if (!invitationPermissions.value.length) { error.value = 'Escolhe pelo menos uma permissão.'; return }
  sending.value = true
  error.value = ''
  try {
    const result = await send<{ message: string }>('/auth/admin/staff/invitations', 'POST', {
      email: email.value.trim(), permissions: invitationPermissions.value,
    })
    email.value = ''
    void feedback.success('Convite enviado', result.message)
  } catch (cause) { error.value = (cause as Error).message }
  finally { sending.value = false }
}
async function savePermissions(member: PlatformMember) {
  if (!member.admin_permissions.length) { error.value = 'Cada membro precisa de pelo menos uma permissão.'; await load(); return }
  savingId.value = member.id
  error.value = ''
  try {
    const result = await send<{ admin_permissions: string[] }>(`/auth/admin/staff/${member.id}/permissions`, 'PATCH', { permissions: member.admin_permissions })
    member.admin_permissions = result.admin_permissions
    void feedback.success('Permissões atualizadas')
  } catch (cause) { error.value = (cause as Error).message; await load() }
  finally { savingId.value = null }
}
async function remove(member: PlatformMember) {
  if (!await feedback.confirm('Remover acesso', `Remover o acesso administrativo de ${member.name}?`, 'Remover')) return
  try { await send(`/auth/admin/staff/${member.id}`, 'DELETE'); await load(); void feedback.success('Acesso removido') }
  catch (cause) { error.value = (cause as Error).message }
}
onMounted(load)
</script>
<template>
  <section class="page-content admin-content">
    <div class="page-title-row"><div><span class="kicker">CONTROLO DE ACESSO</span><h1>Equipa da plataforma</h1><p class="muted">Convida membros e escolhe a que áreas da administração podem aceder.</p></div></div>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <form class="admin-invite-form" @submit.prevent="invite">
      <div class="admin-invite-heading"><span class="admin-invite-icon"><MailPlus :size="18" /></span><div><h2>Convidar membro</h2><p>O convite será enviado por email. As permissões podem ser alteradas depois.</p></div></div>
      <label class="admin-invite-email">Email do membro<input v-model.trim="email" type="email" required maxlength="190" autocomplete="email" placeholder="nome@exemplo.com" /></label>
      <fieldset class="admin-permission-picker"><legend>Permissões iniciais</legend><label v-for="option in permissionOptions" :key="option.id"><input v-model="invitationPermissions" type="checkbox" :value="option.id" /> {{ option.label }}</label></fieldset>
      <button class="button primary admin-invite-submit" :disabled="sending"><MailPlus :size="16" /> {{ sending ? 'A enviar…' : 'Enviar convite' }}</button>
    </form>
    <div class="section-heading"><div><span class="kicker">MEMBROS COM ACESSO</span><h2>Equipa</h2></div><span class="status-pill active">{{ members.length }}</span></div>
    <div v-if="loading" class="loading-state">A carregar equipa…</div>
    <div v-else-if="!members.length" class="empty-state compact-empty"><span class="empty-mark"><Users :size="20" /></span><h3>A equipa administrativa está vazia.</h3><p>Os membros convidados aparecem aqui quando aceitarem o convite.</p></div>
    <div v-else class="admin-team-list"><article v-for="member in members" :key="member.id" class="admin-team-row"><header><span class="staff-avatar"><ShieldCheck :size="16" /></span><div class="admin-team-identity"><b>{{ member.name }}</b><small>{{ member.email }}</small></div><button class="icon-button danger-hover" :aria-label="`Remover ${member.name}`" title="Remover acesso" @click="remove(member)"><Trash2 :size="16" /></button></header><div class="admin-team-permissions"><label v-for="option in permissionOptions" :key="option.id"><input v-model="member.admin_permissions" type="checkbox" :value="option.id" :disabled="savingId === member.id" @change="savePermissions(member)" /> {{ option.label }}</label></div></article></div>
  </section>
</template>
