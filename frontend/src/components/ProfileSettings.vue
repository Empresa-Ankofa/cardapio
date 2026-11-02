<script setup lang="ts">
import { ref } from 'vue'
import { Eye, EyeOff, ImagePlus, Plus, Trash2, X } from '@lucide/vue'
import { api, uploadFile } from '../services/api'
import { feedback } from '../services/feedback'
import { session } from '../services/session'
import type { PaymentMethod, PaymentMethodType } from '../types'

const opened = ref(false)
const activeProfileSection = ref<'restaurant' | 'payments' | 'security'>('restaurant')
const companyName = ref('')
const offersDelivery = ref(false)
const acceptsCash = ref(false)
const acceptsPostpaid = ref(false)
const paymentMethods = ref<PaymentMethod[]>([])
const paymentLoading = ref(false)
const paymentError = ref('')
const busy = ref(false)
const currentPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')
const revealCurrent = ref(false)
const revealNew = ref(false)
const revealConfirm = ref(false)
function hasRestaurantManagementAccess(role?: string) { return role === 'OWNER' || role === 'MANAGER' }
function open() {
  activeProfileSection.value = hasRestaurantManagementAccess(session.user?.role) ? 'restaurant' : 'security'
  companyName.value = session.user?.company_name ?? session.user?.name ?? ''
  offersDelivery.value = session.user?.offers_delivery ?? false
  acceptsCash.value = session.user?.accepts_cash ?? false
  acceptsPostpaid.value = session.user?.accepts_postpaid ?? false
  paymentMethods.value = []
  paymentError.value = ''
  currentPassword.value = ''
  newPassword.value = ''
  confirmPassword.value = ''
  opened.value = true
  if (hasRestaurantManagementAccess(session.user?.role)) void loadPaymentMethods()
}
defineExpose({ open })
async function loadPaymentMethods() {
  paymentLoading.value = true
  try {
    const methods = await api<PaymentMethod[]>('/auth/payment-methods')
    paymentMethods.value = methods.map(method => ({ ...method, key: String(method.id) }))
  } catch (error) { paymentError.value = (error as Error).message }
  finally { paymentLoading.value = false }
}
function addPaymentMethod() {
  paymentMethods.value.push({ key: crypto.randomUUID(), method_type: 'OTHER', label: '', value: '' })
}
function setPaymentMethodType(method: PaymentMethod, type: PaymentMethodType) {
  method.method_type = type
  method.label = type === 'IBAN' ? 'IBAN' : type === 'EXPRESS' ? 'Transferência Express' : ''
  method.account_holder = type === 'IBAN' ? method.account_holder ?? '' : null
}
function removePaymentMethod(index: number) { paymentMethods.value.splice(index, 1) }
async function saveCompany() {
  if (paymentLoading.value || paymentError.value) return
  busy.value = true
  try {
    const result = await api<{ company_name: string; offers_delivery: boolean; accepts_cash: boolean; accepts_postpaid: boolean }>('/auth/profile', {
      method: 'PATCH', body: JSON.stringify({
        company_name: companyName.value.trim(),
        offers_delivery: offersDelivery.value,
        accepts_cash: acceptsCash.value,
        accepts_postpaid: acceptsPostpaid.value,
        payment_methods: paymentMethods.value.map(({ method_type, label, value, account_holder }) => ({
          method_type, label: label.trim(), value: value.trim(), account_holder: method_type === 'IBAN' ? account_holder?.trim() : undefined,
        })),
      }),
    })
    if (session.user) { session.user.company_name = result.company_name; session.user.offers_delivery = result.offers_delivery; session.user.accepts_cash = result.accepts_cash; session.user.accepts_postpaid = result.accepts_postpaid }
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
  <Teleport to="body"><div v-if="opened" class="modal-backdrop profile-modal-backdrop" @click.self="opened = false">
    <section class="profile-dialog" role="dialog" aria-modal="true" aria-labelledby="profile-dialog-title">
      <button class="icon-button close-modal" type="button" aria-label="Fechar" @click="opened = false"><X :size="18" /></button>
      <span class="kicker">IDENTIDADE DA CONTA</span><h2 id="profile-dialog-title">Perfil e empresa</h2>
      <div v-if="hasRestaurantManagementAccess(session.user?.role)" class="profile-mobile-tabs" role="tablist" aria-label="Secções do perfil"><button type="button" role="tab" :aria-selected="activeProfileSection === 'restaurant'" :class="{ selected: activeProfileSection === 'restaurant' }" @click="activeProfileSection = 'restaurant'">Restaurante</button><button type="button" role="tab" :aria-selected="activeProfileSection === 'payments'" :class="{ selected: activeProfileSection === 'payments' }" @click="activeProfileSection = 'payments'">Pagamentos</button><button type="button" role="tab" :aria-selected="activeProfileSection === 'security'" :class="{ selected: activeProfileSection === 'security' }" @click="activeProfileSection = 'security'">Segurança</button></div>
      <div class="profile-settings-layout" :class="{ 'profile-security-active': activeProfileSection === 'security', 'profile-payments-active': activeProfileSection === 'payments', 'profile-no-owner': !hasRestaurantManagementAccess(session.user?.role) }"><form class="profile-form profile-company-form" @submit.prevent="saveCompany">
        <label v-if="hasRestaurantManagementAccess(session.user?.role)">Nome da empresa ou restaurante<input v-model.trim="companyName" required minlength="2" maxlength="160" /></label>
        <label v-if="hasRestaurantManagementAccess(session.user?.role)" class="profile-delivery-toggle"><input v-model="offersDelivery" type="checkbox" /><span><b>Fazemos entregas</b><small>Permite que os clientes escolham entrega no pedido.</small></span></label>
        <label v-if="hasRestaurantManagementAccess(session.user?.role)" class="profile-delivery-toggle"><input v-model="acceptsCash" type="checkbox" /><span><b>Aceitamos pagamento em dinheiro</b><small>O cliente paga quando receber ou levantar o pedido.</small></span></label>
        <label v-if="hasRestaurantManagementAccess(session.user?.role)" class="profile-delivery-toggle"><input v-model="acceptsPostpaid" type="checkbox" /><span><b>Aceitamos pedidos para consumir no restaurante</b><small>O cliente informa a mesa e paga depois de consumir.</small></span></label>
        <div v-if="hasRestaurantManagementAccess(session.user?.role)" class="payment-method-editor"><div class="payment-method-heading"><span><b>Métodos de pagamento</b><small>O cliente escolhe um método no checkout.</small></span><button type="button" class="button small outline" :disabled="paymentLoading || busy || paymentMethods.length >= 10" @click="addPaymentMethod"><Plus :size="15" /> Adicionar</button></div><p v-if="paymentLoading" class="loading-state">A carregar métodos…</p><p v-if="paymentError" class="form-error" role="alert">{{ paymentError }}</p><p v-if="!paymentLoading && !paymentError && !paymentMethods.length" class="payment-method-empty">Ainda não há métodos. Adiciona IBAN, Transferência Express ou outro método.</p><article v-for="(method, index) in paymentMethods" :key="method.key" class="payment-method-row" :class="{ 'payment-method-iban': method.method_type === 'IBAN' }"><label>Tipo<select :value="method.method_type" :disabled="busy || paymentLoading" @change="setPaymentMethodType(method, ($event.target as HTMLSelectElement).value as PaymentMethodType)"><option value="IBAN">IBAN</option><option value="EXPRESS">Transferência Express</option><option value="OTHER">Outro</option></select></label><label>{{ method.method_type === 'IBAN' ? 'Nome/descrição' : 'Nome do método' }}<input v-model.trim="method.label" required minlength="2" maxlength="120" :disabled="busy || paymentLoading" :placeholder="method.method_type === 'IBAN' ? 'IBAN BFA' : method.method_type === 'EXPRESS' ? 'Transferência Express' : 'PayPal, AirTM, IBAN BFA…'" /></label><label>{{ method.method_type === 'IBAN' ? 'IBAN' : method.method_type === 'EXPRESS' ? 'Número Express' : 'Conta, email ou identificador' }}<input v-model.trim="method.value" required minlength="2" maxlength="500" :disabled="busy || paymentLoading" :placeholder="method.method_type === 'IBAN' ? 'AO06…' : method.method_type === 'EXPRESS' ? '+244…' : 'dsds@gmail.com'" /></label><label v-if="method.method_type === 'IBAN'">Titular da conta<input v-model.trim="method.account_holder" required minlength="2" maxlength="120" :disabled="busy || paymentLoading" placeholder="Nome do titular do IBAN" /></label><button type="button" class="icon-button danger-hover payment-method-remove" :disabled="busy || paymentLoading" :aria-label="`Remover método ${method.label || index + 1}`" title="Remover método" @click="removePaymentMethod(index)"><Trash2 :size="16" /></button></article></div>
        <div class="profile-image-grid">
          <div class="profile-image-card"><span class="profile-preview"><img v-if="session.user?.avatar_url" :src="session.user.avatar_url" alt="" /><span v-else>{{ session.user?.name?.slice(0, 1).toUpperCase() }}</span></span><b>Foto do perfil</b><label class="button small outline file-button">Escolher imagem<input type="file" accept="image/png,image/jpeg,image/webp" :disabled="busy" @change="uploadImage($event, 'profile')" /></label></div>
          <div v-if="hasRestaurantManagementAccess(session.user?.role)" class="profile-image-card"><span class="profile-preview logo-preview"><img v-if="session.user.company_logo_url" :src="session.user.company_logo_url" alt="" /><ImagePlus v-else :size="20" /></span><b>Logótipo da empresa</b><label class="button small outline file-button">Escolher imagem<input type="file" accept="image/png,image/jpeg,image/webp" :disabled="busy" @change="uploadImage($event, 'logo')" /></label></div>
        </div>
        <p class="profile-hint">PNG, JPEG ou WebP · até 5 MB. O logótipo aparece nos cardápios públicos.</p>
        <button v-if="hasRestaurantManagementAccess(session.user?.role)" class="button primary full" :disabled="busy || paymentLoading || Boolean(paymentError)">{{ busy ? 'A guardar…' : 'Guardar definições do restaurante' }}</button>
      </form><form class="profile-form password-change-form" @submit.prevent="changePassword">
        <h3>Alterar palavra-passe</h3>
        <label>Palavra-passe atual<span class="password-wrap"><input v-model="currentPassword" :type="revealCurrent ? 'text' : 'password'" autocomplete="current-password" required maxlength="100" /><button type="button" class="reveal" :aria-label="revealCurrent ? 'Ocultar palavra-passe atual' : 'Mostrar palavra-passe atual'" @click="revealCurrent = !revealCurrent"><EyeOff v-if="revealCurrent" :size="17" /><Eye v-else :size="17" /></button></span></label>
        <label>Nova palavra-passe<span class="password-wrap"><input v-model="newPassword" :type="revealNew ? 'text' : 'password'" autocomplete="new-password" required minlength="4" maxlength="100" /><button type="button" class="reveal" :aria-label="revealNew ? 'Ocultar nova palavra-passe' : 'Mostrar nova palavra-passe'" @click="revealNew = !revealNew"><EyeOff v-if="revealNew" :size="17" /><Eye v-else :size="17" /></button></span></label>
        <label>Confirmar nova palavra-passe<span class="password-wrap"><input v-model="confirmPassword" :type="revealConfirm ? 'text' : 'password'" autocomplete="new-password" required minlength="4" maxlength="100" /><button type="button" class="reveal" :aria-label="revealConfirm ? 'Ocultar confirmação da palavra-passe' : 'Mostrar confirmação da palavra-passe'" @click="revealConfirm = !revealConfirm"><EyeOff v-if="revealConfirm" :size="17" /><Eye v-else :size="17" /></button></span></label>
        <button class="button primary full" :disabled="busy">{{ busy ? 'A alterar…' : 'Alterar palavra-passe' }}</button>
      </form>
      </div>
    </section>
  </div></Teleport>
</template>
