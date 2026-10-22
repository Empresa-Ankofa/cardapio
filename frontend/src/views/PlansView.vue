<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ArrowRight, Check, ChevronDown, ClipboardList, Clock3, FileText, Send, Sparkles, X } from '@lucide/vue'
import { api, apiFile, send } from '../services/api'
import { feedback } from '../services/feedback'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import type { PaymentMethod, Plan, Subscription, UpgradeRequest } from '../types'
const route = useRoute()
const confirmDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
const plans = ref<Plan[]>([])
const requests = ref<UpgradeRequest[]>([])
const paymentMethods = ref<PaymentMethod[]>([])
const requestTarget = ref<Plan | null>(null)
const selectedPaymentMethodId = ref<number | null>(null)
const proofFile = ref<File | null>(null)
const requestMessage = ref('')
const requestOpen = ref(false)
const current = ref<Subscription | null>(null)
const loading = ref(false)
const sending = ref<number | null>(null)
const showRequests = ref(false)
const error = ref('')
const pendingFor = computed(() => new Set(requests.value.filter(item => item.status === 'PENDING').map(item => item.requested_plan)))
const labels: Record<string, string> = { PENDING: 'Pendente', APPROVED: 'Aprovado', REJECTED: 'Rejeitado', CANCELLED: 'Cancelado' }
function money(plan: Plan) { return Number(plan.price) === 0 ? 'Grátis' : new Intl.NumberFormat('pt-AO', { style: 'currency', currency: plan.currency }).format(Number(plan.price)) }
async function load() {
  loading.value = true
  try {
    const results = await Promise.all([
      api<Plan[]>('/plans'),
      api<UpgradeRequest[]>('/requests'),
      api<Subscription>('/subscription'),
      api<PaymentMethod[]>('/public/payment-methods'),
    ])
    plans.value = results[0]; requests.value = results[1]; current.value = results[2]; paymentMethods.value = results[3]
  }
  catch (e) { error.value = (e as Error).message }
  finally { loading.value = false }
}
async function requestPlan(plan: Plan) {
  requestTarget.value = plan
  selectedPaymentMethodId.value = paymentMethods.value[0]?.id ?? null
  proofFile.value = null
  requestMessage.value = ''
  error.value = ''
  requestOpen.value = true
}
function selectProof(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0] ?? null
  if (file && file.size > 10 * 1024 * 1024) {
    error.value = 'O comprovativo não pode exceder 10 MB.'
    proofFile.value = null
    return
  }
  proofFile.value = file
  error.value = ''
}
async function submitUpgradeRequest() {
  if (!requestTarget.value || !selectedPaymentMethodId.value || !proofFile.value) {
    error.value = 'Escolhe um método de pagamento e anexa o comprovativo.'
    return
  }
  sending.value = requestTarget.value.id; error.value = ''
  try {
    const body = new FormData()
    body.append('plan_id', String(requestTarget.value.id))
    body.append('payment_method_id', String(selectedPaymentMethodId.value))
    body.append('proof', proofFile.value)
    if (requestMessage.value.trim()) body.append('message', requestMessage.value.trim())
    const request = await api<{ id: number }>('/requests', { method: 'POST', body })
    requestOpen.value = false
    showRequests.value = true
    await load()
    void feedback.success('Pedido enviado', `A solicitação #${request.id} está pendente de confirmação.`)
  }
  catch (e) { error.value = (e as Error).message }
  finally { sending.value = null }
}
async function openRequestProof(item: UpgradeRequest) {
  const popup = window.open('about:blank', '_blank')
  if (!popup) { void feedback.error('Janela bloqueada', 'Permite abrir uma nova aba para ver o comprovativo.'); return }
  try {
    const file = await apiFile(`/requests/${item.id}/proof`)
    popup.location.href = URL.createObjectURL(file)
  } catch (e) { popup.close(); void feedback.error('Não foi possível abrir o comprovativo', (e as Error).message) }
}
async function cancelRequest(item: UpgradeRequest) {
  if (!await confirmDialog.value?.open('Cancelar este pedido?', `O pedido para o plano ${item.requested_plan} será cancelado.`, 'Cancelar pedido')) return
  try { await send(`/requests/${item.id}/cancel`, 'PATCH'); await load() } catch (e) { error.value = (e as Error).message }
}
onMounted(() => { showRequests.value = route.query.requests === '1'; void load() })
watch(() => route.query.requests, value => { if (value === '1') showRequests.value = true })
</script>
<template>
  <section class="page-content">
    <div class="page-title-row"><div><span class="kicker">CRESCE AO TEU RITMO</span><h1>Planos para a tua mesa</h1><p class="muted">Compara os planos e acompanha os teus pedidos de alteração.</p></div><button class="button outline" type="button" :aria-expanded="showRequests" aria-controls="plan-requests" @click="showRequests = !showRequests"><ClipboardList :size="16" /> {{ showRequests ? 'Ocultar solicitações' : 'Ver solicitações' }}<span class="request-count">{{ requests.length }}</span><ChevronDown :size="15" :class="{ 'chevron-open': showRequests }" /></button></div>
    <ConfirmDialog ref="confirmDialog" />
    <p v-if="error" class="form-error">{{ error }}</p>
    <div class="current-plan-strip"><span class="metric-icon green"><Sparkles :size="18" /></span><div><small>O TEU PLANO ATUAL</small><b>{{ current?.name ?? 'A carregar…' }}</b></div><span class="plan-usage">{{ current?.menus_used ?? 0 }} / {{ current?.max_menus ?? '∞' }} menus utilizados</span></div>
    <div v-if="loading" class="loading-state">A carregar planos ativos…</div>
    <div v-else class="plans-grid"><article v-for="plan in plans" :key="plan.id" class="plan-card" :class="{ 'current-plan': plan.id === current?.plan_id, 'featured-plan': plan.slug === 'pro' }"><span v-if="plan.id === current?.plan_id" class="plan-ribbon">PLANO ATUAL</span><span v-else-if="plan.slug === 'pro'" class="plan-ribbon warm">MAIS ESPAÇO</span><span class="plan-kicker">{{ plan.slug.toUpperCase() }}</span><h2>{{ plan.name }}</h2><p class="plan-description">{{ plan.description }}</p><div class="plan-price">{{ money(plan) }}<small v-if="Number(plan.price) > 0"> / mês</small></div><div class="plan-limit"><Check :size="16" /> Até {{ plan.max_menus ?? 'ilimitados' }} menus</div><button class="button full" :class="plan.id === current?.plan_id ? 'quiet' : 'primary'" :disabled="plan.id === current?.plan_id || sending === plan.id || pendingFor.has(plan.name)" @click="requestPlan(plan)">{{ plan.id === current?.plan_id ? 'Plano atual' : pendingFor.has(plan.name) ? 'Solicitação pendente' : sending === plan.id ? 'A enviar…' : 'Solicitar plano' }}<ArrowRight v-if="plan.id !== current?.plan_id" :size="16" /></button><small class="plan-footnote">{{ Number(plan.price) === 0 ? 'Sem custo adicional' : 'Ativação após validação do comprovativo' }}</small></article></div>
    <section v-if="showRequests" id="plan-requests" class="plan-requests-panel"><div class="section-heading"><div><span class="kicker">HISTÓRICO</span><h2>As minhas solicitações</h2></div></div><div v-if="loading" class="loading-state">A carregar solicitações…</div><div v-else-if="!requests.length" class="empty-state compact-empty"><span class="empty-mark"><Send :size="21" /></span><h3>Sem solicitações por agora.</h3><p>Quando pedires uma alteração de plano, o estado aparece aqui.</p></div><div v-else class="request-list"><article v-for="item in requests" :key="item.id" class="request-row"><span class="request-icon" :class="item.status.toLowerCase()"><Clock3 :size="18" /></span><div class="request-info"><b>{{ item.current_plan }} <ArrowRight :size="14" /> {{ item.requested_plan }}</b><small>{{ new Date(item.created_at).toLocaleDateString('pt-PT', { dateStyle: 'medium' }) }} · {{ Number(item.price).toLocaleString('pt-AO') }} {{ item.currency }}<span v-if="item.payment_method_label"> · {{ item.payment_method_label }}</span></small><p v-if="item.admin_note" class="admin-note">{{ item.status === 'REJECTED' ? 'Motivo da rejeição' : 'Nota da administração' }}: {{ item.admin_note }}</p></div><button v-if="item.has_proof" class="button small outline" @click="openRequestProof(item)"><FileText :size="14" /> Comprovativo</button><span class="status-pill" :class="item.status.toLowerCase()">{{ labels[item.status] }}</span><button v-if="item.status === 'PENDING'" class="icon-button danger-hover" title="Cancelar solicitação" @click="cancelRequest(item)"><X :size="16" /></button></article></div></section>
    <div v-if="requestOpen && requestTarget" class="modal-backdrop" @click.self="requestOpen = false"><section class="upgrade-request-dialog" role="dialog" aria-modal="true" aria-labelledby="upgrade-request-title"><button class="icon-button close-modal" type="button" aria-label="Fechar" @click="requestOpen = false"><X :size="18" /></button><span class="kicker">SOLICITAR UPGRADE</span><h2 id="upgrade-request-title">{{ requestTarget.name }}</h2><p class="upgrade-request-price">{{ money(requestTarget) }}<span v-if="Number(requestTarget.price) > 0"> / mês</span></p><p class="muted">Escolhe um método, paga e envia o comprovativo. A subscrição será ativada após validação.</p><form class="upgrade-request-form" @submit.prevent="submitUpgradeRequest"><fieldset v-if="paymentMethods.length" class="payment-method-options"><legend>Forma de pagamento</legend><label v-for="method in paymentMethods" :key="method.id" class="payment-method-option"><input v-model.number="selectedPaymentMethodId" type="radio" name="upgrade-payment" :value="method.id" required /><span><b>{{ method.label }}</b><small v-if="method.account_holder">Titular: {{ method.account_holder }}</small><code>{{ method.value }}</code></span></label></fieldset><p v-else class="form-error">A plataforma ainda não configurou formas de pagamento.</p><label>Comprovativo de pagamento<input type="file" required accept="application/pdf,image/png,image/jpeg,image/webp" @change="selectProof" /><small>{{ proofFile?.name || 'PDF, PNG, JPEG ou WebP · até 10 MB' }}</small></label><label>Mensagem (opcional)<textarea v-model.trim="requestMessage" rows="2" maxlength="1000" placeholder="Informação adicional para a equipa da plataforma" /></label><p v-if="error" class="form-error" role="alert">{{ error }}</p><button class="button primary full" :disabled="sending !== null || !paymentMethods.length || !proofFile || !selectedPaymentMethodId">{{ sending !== null ? 'A enviar…' : 'Enviar solicitação' }}</button></form></section></div>
  </section>
</template>
