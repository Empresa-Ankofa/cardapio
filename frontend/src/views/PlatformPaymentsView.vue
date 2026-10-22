<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Plus, Save, Trash2 } from '@lucide/vue'
import { api, send } from '../services/api'
import { feedback } from '../services/feedback'
import type { PaymentMethod, PaymentMethodType } from '../types'
const methods = ref<PaymentMethod[]>([])
const loading = ref(true)
const saving = ref(false)
const error = ref('')
async function load() {
  loading.value = true
  try { methods.value = (await api<PaymentMethod[]>('/admin/payment-methods')).map(method => ({ ...method, key: String(method.id) })); error.value = '' }
  catch (cause) { error.value = (cause as Error).message }
  finally { loading.value = false }
}
function addMethod() { methods.value.push({ key: crypto.randomUUID(), method_type: 'OTHER', label: '', value: '' }) }
function changeType(method: PaymentMethod, type: PaymentMethodType) {
  method.method_type = type
  method.label = type === 'IBAN' ? 'IBAN' : type === 'EXPRESS' ? 'Transferência Express' : ''
  method.account_holder = type === 'IBAN' ? method.account_holder ?? '' : null
}
async function save() {
  if (methods.value.some(method => !method.label.trim() || !method.value.trim() || (method.method_type === 'IBAN' && !method.account_holder?.trim()))) {
    error.value = 'Preenche o nome, os dados e o titular de cada IBAN.'
    return
  }
  saving.value = true
  error.value = ''
  try {
    await send('/admin/payment-methods', 'PATCH', { payment_methods: methods.value.map(({ method_type, label, value, account_holder }) => ({
      method_type, label: label.trim(), value: value.trim(), account_holder: method_type === 'IBAN' ? account_holder?.trim() : undefined,
    })) })
    await load()
    void feedback.success('Métodos de pagamento da plataforma atualizados')
  } catch (cause) { error.value = (cause as Error).message }
  finally { saving.value = false }
}
onMounted(load)
</script>
<template>
  <section class="page-content admin-content">
    <div class="page-title-row"><div><span class="kicker">PAGAMENTO DE UPGRADES</span><h1>Pagamentos da plataforma</h1><p class="muted">Os métodos configurados aparecem aos restaurantes ao solicitar um plano pago.</p></div><button class="button primary" :disabled="saving || loading" @click="save"><Save :size="16" /> {{ saving ? 'A guardar…' : 'Guardar métodos' }}</button></div>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <div v-if="loading" class="loading-state">A carregar métodos…</div>
    <div v-else class="platform-payment-editor">
      <p v-if="!methods.length" class="payment-method-empty">Ainda não há métodos. Adiciona IBAN, Transferência Express ou outro método para receber pagamentos de upgrades.</p>
      <article v-for="(method, index) in methods" :key="method.key" class="platform-payment-row" :class="{ 'payment-method-iban': method.method_type === 'IBAN' }">
        <label>Tipo<select :value="method.method_type" :disabled="saving" @change="changeType(method, ($event.target as HTMLSelectElement).value as PaymentMethodType)"><option value="IBAN">IBAN</option><option value="EXPRESS">Transferência Express</option><option value="OTHER">Outro</option></select></label>
        <label>Nome/descrição<input v-model.trim="method.label" required minlength="2" maxlength="120" :disabled="saving" :placeholder="method.method_type === 'IBAN' ? 'IBAN BFA' : method.method_type === 'EXPRESS' ? 'Transferência Express' : 'PayPal, AirTM…'" /></label>
        <label>{{ method.method_type === 'IBAN' ? 'IBAN' : method.method_type === 'EXPRESS' ? 'Número Express' : 'Conta, email ou identificador' }}<input v-model.trim="method.value" required minlength="2" maxlength="500" :disabled="saving" placeholder="IBAN, número ou conta" /></label>
        <label v-if="method.method_type === 'IBAN'">Titular da conta<input v-model.trim="method.account_holder" required minlength="2" maxlength="120" :disabled="saving" placeholder="Nome do titular" /></label>
        <button type="button" class="icon-button danger-hover" :aria-label="`Remover ${method.label || index + 1}`" title="Remover método" :disabled="saving" @click="methods.splice(index, 1)"><Trash2 :size="16" /></button>
      </article>
      <button class="button outline" :disabled="saving || methods.length >= 10" @click="addMethod"><Plus :size="16" /> Adicionar método</button>
    </div>
  </section>
</template>
