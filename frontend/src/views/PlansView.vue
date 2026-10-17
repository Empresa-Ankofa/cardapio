<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowRight, Check, Clock3, Send, Sparkles, X } from '@lucide/vue'
import { api, send } from '../services/api'
import { feedback } from '../services/feedback'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import type { Plan, Subscription, UpgradeRequest } from '../types'
const props = defineProps<{ requestsOnly?: boolean }>()
interface PlatformContact { whatsapp: string | null; email: string | null }
const confirmDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
const plans = ref<Plan[]>([])
const requests = ref<UpgradeRequest[]>([])
const current = ref<Subscription | null>(null)
const contact = ref<PlatformContact>({ whatsapp: null, email: null })
const loading = ref(false)
const sending = ref<number | null>(null)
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
      api<PlatformContact>('/public/contact').catch(() => ({ whatsapp: null, email: null })),
    ])
    plans.value = results[0]; requests.value = results[1]; current.value = results[2]; contact.value = results[3]
  }
  catch (e) { error.value = (e as Error).message }
  finally { loading.value = false }
}
async function requestPlan(plan: Plan) {
  if (!await confirmDialog.value?.open('Solicitar este plano?', `Vamos registar o teu pedido para o plano ${plan.name}. Não será processado qualquer pagamento.`, 'Enviar pedido')) return
  sending.value = plan.id; error.value = ''
  try {
    const request = await send<{ id: number }>('/requests', 'POST', { plan_id: plan.id })
    await load()
    await feedback.contactOptions({
      title: 'Pedido registado',
      text: 'A equipa da plataforma vai ajudar-te a concluir o upgrade. Escolhe como preferes entrar em contacto.',
      whatsapp: contact.value.whatsapp,
      email: contact.value.email,
      message: `Olá! Solicitei o plano ${plan.name} na Mesa Verde (pedido #${request.id}). Gostaria de saber os próximos passos.`,
    })
  }
  catch (e) { error.value = (e as Error).message }
  finally { sending.value = null }
}
async function cancelRequest(item: UpgradeRequest) {
  if (!await confirmDialog.value?.open('Cancelar este pedido?', `O pedido para o plano ${item.requested_plan} será cancelado.`, 'Cancelar pedido')) return
  try { await send(`/requests/${item.id}/cancel`, 'PATCH'); await load() } catch (e) { error.value = (e as Error).message }
}
onMounted(load)
watch(() => props.requestsOnly, load)
</script>
<template>
  <section class="page-content">
    <div class="page-title-row"><div><span class="kicker">{{ props.requestsOnly ? 'HISTÓRICO DE PEDIDOS' : 'CRESCE AO TEU RITMO' }}</span><h1>{{ props.requestsOnly ? 'As minhas solicitações' : 'Planos para a tua mesa' }}</h1><p class="muted">{{ props.requestsOnly ? 'Acompanha cada pedido de alteração de plano.' : 'Escolhe um plano. A ativação é manual nesta demonstração.' }}</p></div><RouterLink v-if="props.requestsOnly" to="/app/plans" class="button outline">Ver planos <ArrowRight :size="15" /></RouterLink></div>
    <ConfirmDialog ref="confirmDialog" />
    <p v-if="error" class="form-error">{{ error }}</p>
    <template v-if="!props.requestsOnly">
      <div class="current-plan-strip"><span class="metric-icon green"><Sparkles :size="18" /></span><div><small>O TEU PLANO ATUAL</small><b>{{ current?.name ?? 'A carregar…' }}</b></div><span class="plan-usage">{{ current?.menus_used ?? 0 }} / {{ current?.max_menus ?? '∞' }} menus utilizados</span></div>
      <div v-if="loading" class="loading-state">A carregar planos ativos…</div><div v-else class="plans-grid"><article v-for="plan in plans" :key="plan.id" class="plan-card" :class="{ 'current-plan': plan.id === current?.plan_id, 'featured-plan': plan.slug === 'pro' }"><span v-if="plan.id === current?.plan_id" class="plan-ribbon">PLANO ATUAL</span><span v-else-if="plan.slug === 'pro'" class="plan-ribbon warm">MAIS ESPAÇO</span><span class="plan-kicker">{{ plan.slug.toUpperCase() }}</span><h2>{{ plan.name }}</h2><p class="plan-description">{{ plan.description }}</p><div class="plan-price">{{ money(plan) }}<small v-if="Number(plan.price) > 0"> / mês</small></div><div class="plan-limit"><Check :size="16" /> Até {{ plan.max_menus ?? 'ilimitados' }} menus</div><button class="button full" :class="plan.id === current?.plan_id ? 'quiet' : 'primary'" :disabled="plan.id === current?.plan_id || sending === plan.id || pendingFor.has(plan.name)" @click="requestPlan(plan)">{{ plan.id === current?.plan_id ? 'Plano atual' : pendingFor.has(plan.name) ? 'Solicitação pendente' : sending === plan.id ? 'A enviar…' : 'Solicitar plano' }}<ArrowRight v-if="plan.id !== current?.plan_id" :size="16" /></button><small class="plan-footnote">{{ Number(plan.price) === 0 ? 'Sem compromisso mensal' : 'Ativação manual · sem pagamento nesta demo' }}</small></article></div>
    </template>
    <template v-else>
      <div v-if="loading" class="loading-state">A carregar solicitações…</div><div v-else-if="!requests.length" class="empty-state"><span class="empty-mark"><Send :size="21" /></span><h3>Sem solicitações por agora.</h3><p>Quando pedires um upgrade, o estado aparece aqui.</p><RouterLink to="/app/plans" class="button primary">Consultar planos <ArrowRight :size="16" /></RouterLink></div><div v-else class="request-list"><article v-for="item in requests" :key="item.id" class="request-row"><span class="request-icon" :class="item.status.toLowerCase()"><Clock3 :size="18" /></span><div class="request-info"><b>{{ item.current_plan }} <ArrowRight :size="14" /> {{ item.requested_plan }}</b><small>{{ new Date(item.created_at).toLocaleDateString('pt-PT', { dateStyle: 'medium' }) }} · {{ Number(item.price).toLocaleString('pt-AO') }} {{ item.currency }}</small><p v-if="item.admin_note" class="admin-note">Nota da administração: {{ item.admin_note }}</p></div><span class="status-pill" :class="item.status.toLowerCase()">{{ labels[item.status] }}</span><button v-if="item.status === 'PENDING'" class="icon-button danger-hover" title="Cancelar solicitação" @click="cancelRequest(item)"><X :size="16" /></button></article></div>
    </template>
  </section>
</template>
