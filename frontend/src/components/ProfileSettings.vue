<script setup lang="ts">
import { ref } from 'vue'
import { Eye, EyeOff, ImagePlus, X } from '@lucide/vue'
import { api, uploadFile } from '../services/api'
import { feedback } from '../services/feedback'
import { session } from '../services/session'

const opened = ref(false)
const companyName = ref('')
const offersDelivery = ref(false)
const paymentInstructions = ref('')
const busy = ref(false)
const currentPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')
const revealCurrent = ref(false)
const revealNew = ref(false)
const revealConfirm = ref(false)
function open() {
  companyName.value = session.user?.company_name ?? session.user?.name ?? ''
  offersDelivery.value = session.user?.offers_delivery ?? false
  paymentInstructions.value = session.user?.payment_instructions ?? ''
  currentPassword.value = ''
  newPassword.value = ''
  confirmPassword.value = ''
  opened.value = true
}
defineExpose({ open })
async function saveCompany() {
  busy.value = true
  try {
    const result = await api<{ company_name: string; offers_delivery: boolean; payment_instructions: string | null }>('/auth/profile', {
      method: 'PATCH', body: JSON.stringify({ company_name: companyName.value.trim(), offers_delivery: offersDelivery.value, payment_instructions: paymentInstructions.value.trim() }),
    })
    if (session.user) { session.user.company_name = result.company_name; session.user.offers_delivery = result.offers_delivery; session.user.payment_instructions = result.payment_instructions }
    void feedback.success('Definições atualizadas')
  } catch (error) { void feedback.error('Não foi possível guardar', (error as Error).message) }
  finally { busy.value = false }
}
async function changePassword() {
  if (newPassword.value !== confirmPassword.value) {
    void feedback.error('Confirma a palavra-passe', 'As palavras-passe não coincidem.')
    return
  }
  busy.value = true
  try {
    const result = await api<{ message: string }>('/auth/change-password', {
      method: 'POST', body: JSON.stringify({ current_password: currentPassword.value, new_password: newPassword.value }),
    })
    currentPassword.value = ''
    newPassword.value = ''
    confirmPassword.value = ''
    void feedback.success('Palavra-passe alterada', result.message)
  } catch (error) { void feedback.error('Não foi possível alterar', (error as Error).message) }
  finally { busy.value = false }
}
async function uploadImage(event: Event, kind: 'profile' | 'logo') {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  busy.value = true
  try {
    const path = kind === 'profile' ? '/uploads/profile' : '/uploads/company-logo'
    const result = await uploadFile<{ url: string }>(path, file)
    if (session.user && kind === 'profile') session.user.avatar_url = result.url
    if (session.user && kind === 'logo') session.user.company_logo_url = result.url
    void feedback.success(kind === 'profile' ? 'Foto de perfil atualizada' : 'Logótipo da empresa atualizado')
  } catch (error) { void feedback.error('Não foi possível carregar a imagem', (error as Error).message) }
  finally { busy.value = false; input.value = '' }
}
</script>
<template>
  <button class="avatar profile-avatar-trigger" type="button" title="Gerir perfil e identidade da empresa" @click="open">
    <img v-if="session.user?.avatar_url" :src="session.user.avatar_url" alt="Foto de perfil" />
    <span v-else>{{ session.user?.name?.slice(0, 1).toUpperCase() }}</span>
    <ImagePlus class="avatar-edit-icon" :size="13" />
  </button>
  <div v-if="opened" class="modal-backdrop" @click.self="opened = false">
    <section class="profile-dialog" role="dialog" aria-modal="true" aria-labelledby="profile-dialog-title">
      <button class="icon-button close-modal" type="button" aria-label="Fechar" @click="opened = false"><X :size="18" /></button>
      <span class="kicker">IDENTIDADE DA CONTA</span><h2 id="profile-dialog-title">Perfil e empresa</h2>
      <form class="profile-form" @submit.prevent="saveCompany">
        <label v-if="session.user?.role === 'OWNER'">Nome da empresa ou restaurante<input v-model.trim="companyName" required minlength="2" maxlength="160" /></label>
        <label v-if="session.user?.role === 'OWNER'" class="profile-delivery-toggle"><input v-model="offersDelivery" type="checkbox" /><span><b>Fazemos entregas</b><small>Permite que os clientes escolham entrega no pedido.</small></span></label>
        <label v-if="session.user?.role === 'OWNER'">Dados para pagamento<textarea v-model.trim="paymentInstructions" rows="3" maxlength="500" placeholder="IBAN e titular, ou número de Transferência Express" /><small>Podes indicar IBAN, Transferência Express ou ambos. Estas instruções aparecem no checkout antes do comprovativo.</small></label>
        <div class="profile-image-grid">
          <div class="profile-image-card"><span class="profile-preview"><img v-if="session.user?.avatar_url" :src="session.user.avatar_url" alt="" /><span v-else>{{ session.user?.name?.slice(0, 1).toUpperCase() }}</span></span><b>Foto do perfil</b><label class="button small outline file-button">Escolher imagem<input type="file" accept="image/png,image/jpeg,image/webp" :disabled="busy" @change="uploadImage($event, 'profile')" /></label></div>
          <div v-if="session.user?.role === 'OWNER'" class="profile-image-card"><span class="profile-preview logo-preview"><img v-if="session.user.company_logo_url" :src="session.user.company_logo_url" alt="" /><ImagePlus v-else :size="20" /></span><b>Logótipo da empresa</b><label class="button small outline file-button">Escolher imagem<input type="file" accept="image/png,image/jpeg,image/webp" :disabled="busy" @change="uploadImage($event, 'logo')" /></label></div>
        </div>
        <p class="profile-hint">PNG, JPEG ou WebP · até 5 MB. O logótipo aparece nos cardápios públicos.</p>
        <button v-if="session.user?.role === 'OWNER'" class="button primary full" :disabled="busy">{{ busy ? 'A guardar…' : 'Guardar definições do restaurante' }}</button>
      </form>
      <form class="profile-form password-change-form" @submit.prevent="changePassword">
        <h3>Alterar palavra-passe</h3>
        <label>Palavra-passe atual<span class="password-wrap"><input v-model="currentPassword" :type="revealCurrent ? 'text' : 'password'" autocomplete="current-password" required maxlength="100" /><button type="button" class="reveal" :aria-label="revealCurrent ? 'Ocultar palavra-passe atual' : 'Mostrar palavra-passe atual'" @click="revealCurrent = !revealCurrent"><EyeOff v-if="revealCurrent" :size="17" /><Eye v-else :size="17" /></button></span></label>
        <label>Nova palavra-passe<span class="password-wrap"><input v-model="newPassword" :type="revealNew ? 'text' : 'password'" autocomplete="new-password" required minlength="10" maxlength="100" /><button type="button" class="reveal" :aria-label="revealNew ? 'Ocultar nova palavra-passe' : 'Mostrar nova palavra-passe'" @click="revealNew = !revealNew"><EyeOff v-if="revealNew" :size="17" /><Eye v-else :size="17" /></button></span></label>
        <label>Confirmar nova palavra-passe<span class="password-wrap"><input v-model="confirmPassword" :type="revealConfirm ? 'text' : 'password'" autocomplete="new-password" required minlength="10" maxlength="100" /><button type="button" class="reveal" :aria-label="revealConfirm ? 'Ocultar confirmação da palavra-passe' : 'Mostrar confirmação da palavra-passe'" @click="revealConfirm = !revealConfirm"><EyeOff v-if="revealConfirm" :size="17" /><Eye v-else :size="17" /></button></span></label>
        <button class="button primary full" :disabled="busy">{{ busy ? 'A alterar…' : 'Alterar palavra-passe' }}</button>
      </form>
    </section>
  </div>
</template>
