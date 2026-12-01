<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Check, FileText, RefreshCw, X } from '@lucide/vue'
import { api, apiFile, send } from '../services/api'
import { feedback } from '../services/feedback'

interface Order {
  id: number; order_code: string; menu_name: string; customer_name: string; customer_phone: string
  fulfillment: 'PICKUP' | 'DELIVERY' | 'DINE_IN'; delivery_address?: string; table_reference?: string | null
  payment_type: 'TRANSFER' | 'CASH' | 'POSTPAID'; payment_status: 'UNPAID' | 'PAID'; paid_method?: string | null; paid_by_name?: string | null
  payment_method_label?: string | null; has_proof: boolean; total: string; currency: string; status: string
  rejection_reason?: string; created_at: string; items_summary?: string
}
const orders = ref<Order[]>([])
const loading = ref(true)
const error = ref('')
const busyId = ref<number | null>(null)
const receivedMethods = ref<Record<number, 'CASH' | 'CARD' | 'TRANSFER' | 'OTHER'>>({})
const filter = ref('PENDING')
const tabs = [
  { id: 'PENDING', label: 'Novos' }, { id: 'UNPAID', label: 'Por pagar' }, { id: 'APPROVED', label: 'Validados' },
  { id: 'PREPARING', label: 'Em preparação' }, { id: 'READY', label: 'Prontos' },
  { id: 'COMPLETED', label: 'Concluídos' }, { id: 'REJECTED', label: 'Rejeitados' }, { id: 'CANCELLED', label: 'Cancelados' },
]
const next: Record<string, { status: string; label: string }[]> = {
  APPROVED: [{ status: 'PREPARING', label: 'Iniciar preparação' }, { status: 'CANCELLED', label: 'Cancelar' }],
  PREPARING: [{ status: 'READY', label: 'Marcar pronto' }], READY: [{ status: 'COMPLETED', label: 'Concluir' }],
}
function money(value: string | number, currency = 'AOA') { return new Intl.NumberFormat('pt-AO', { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(value)) }
function date(value: string) { return new Intl.DateTimeFormat('pt-AO', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value)) }
async function load() {
  loading.value = true
  try {
    const query = filter.value === 'UNPAID' ? 'payment_status=UNPAID' : `status=${filter.value}`
    orders.value = await api<Order[]>(`/orders?${query}`)
    for (const order of orders.value) {
      receivedMethods.value[order.id] ??= order.payment_type === 'TRANSFER' ? 'TRANSFER' : 'CASH'
    }
    error.value = ''
  }
  catch (cause) { error.value = (cause as Error).message }
  finally { loading.value = false }
}
async function openProof(order: Order) {
  const popup = window.open('about:blank', '_blank')
  if (!popup) { void feedback.error('Janela bloqueada', 'Permite abrir uma nova aba para consultar o comprovativo.'); return }
  try {
    const blob = await apiFile(`/orders/${order.id}/proof`)
    const url = URL.createObjectURL(blob)
    popup.location.href = url
    window.setTimeout(() => URL.revokeObjectURL(url), 120_000)
  } catch (cause) { popup.close(); void feedback.error('Não foi possível abrir o comprovativo', (cause as Error).message) }
}
async function changeStatus(order: Order, status: string) {
  let rejection_reason: string | undefined
  if (status === 'REJECTED') {
    const reason = await feedback.note('Rejeitar pedido', 'Indica o motivo da rejeição, que será enviado ao cliente.', 'Ex.: produto esgotado, restaurante fechado…')
    if (reason === null) return
    rejection_reason = reason.trim()
    if (!rejection_reason) {
      void feedback.error('Motivo em falta', 'Indica o motivo da rejeição para informar o cliente.')
      return
    }
  }
  busyId.value = order.id
  try {
    await send(`/orders/${order.id}/status`, 'PATCH', { status, rejection_reason })
    void feedback.success(status === 'REJECTED' ? 'Pedido rejeitado' : 'Estado atualizado')
    await load()
  } catch (cause) { error.value = (cause as Error).message }
  finally { busyId.value = null }
}
async function markPaid(order: Order) {
  busyId.value = order.id
  try {
    await send(`/orders/${order.id}/payment`, 'PATCH', { method: receivedMethods.value[order.id] ?? 'CASH' })
    void feedback.success('Pagamento registado')
    await load()
  } catch (cause) { error.value = (cause as Error).message }
  finally { busyId.value = null }
}
onMounted(load)
</script>
<template>
  <section class="page-content">
    <div class="page-title-row"><div><span class="kicker">OPERAÇÃO DO RESTAURANTE</span><h1>Pedidos</h1><p class="muted">Confirma transferências ou encomendas em dinheiro e acompanha a preparação.</p></div><button class="icon-button" title="Atualizar pedidos" aria-label="Atualizar pedidos" @click="load"><RefreshCw :size="17" /></button></div>
    <nav class="order-tabs" aria-label="Filtrar pedidos"><button v-for="tab in tabs" :key="tab.id" :class="{ selected: filter === tab.id }" @click="filter = tab.id; load()">{{ tab.label }}</button></nav>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <div v-if="loading" class="loading-state">A carregar pedidos…</div>
    <div v-else-if="!orders.length" class="empty-state compact-empty"><span class="empty-mark"><FileText :size="20" /></span><h3>Não há pedidos nesta lista.</h3><p>Os novos pedidos aparecem aqui depois de serem enviados pelos clientes.</p></div>
    <div v-else class="order-list">
      <article v-for="order in orders" :key="order.id" class="order-row">
        <div class="order-row-heading"><div><span class="order-code">{{ order.order_code }}</span><span class="status-pill" :class="order.status.toLowerCase()">{{ order.payment_type === 'CASH' && order.status === 'APPROVED' ? 'Confirmada' : tabs.find(tab => tab.id === order.status)?.label ?? order.status }}</span></div><small>{{ date(order.created_at) }}</small></div>
        <div class="order-customer"><b>{{ order.customer_name }}</b><a :href="`tel:${order.customer_phone}`">{{ order.customer_phone }}</a><span>{{ order.fulfillment === 'DINE_IN' ? `Consumo no restaurante · Mesa ${order.table_reference}` : order.fulfillment === 'DELIVERY' ? `Entrega · ${order.delivery_address}` : 'Levantamento no restaurante' }}</span><small>Pagamento: {{ order.payment_status === 'PAID' ? `Pago · ${{ CASH: 'Dinheiro', CARD: 'Cartão', TRANSFER: 'Transferência', OTHER: 'Outro' }[order.paid_method ?? 'OTHER']}` : `${order.payment_method_label || 'Por pagar'} · Por pagar` }}</small><small v-if="order.paid_by_name">Registado por {{ order.paid_by_name }}</small></div>
        <div class="order-summary"><span>{{ order.menu_name }}<small class="order-items-summary">{{ order.items_summary }}</small></span><b>{{ money(order.total, order.currency) }}</b></div>
        <p v-if="order.rejection_reason" class="order-reason">Motivo: {{ order.rejection_reason }}</p>
        <div class="order-actions"><button v-if="order.has_proof" class="button small outline" @click="openProof(order)"><FileText :size="15" /> Ver comprovativo</button><template v-if="order.status === 'PENDING'"><button class="button small primary" :disabled="busyId === order.id" @click="changeStatus(order, 'APPROVED')"><Check :size="15" /> {{ order.payment_type === 'TRANSFER' ? 'Validar transferência' : 'Confirmar pedido' }}</button><button class="button small reject-action" :disabled="busyId === order.id" @click="changeStatus(order, 'REJECTED')"><X :size="15" /> Rejeitar</button></template><template v-if="order.payment_status === 'UNPAID' && !['PENDING', 'REJECTED', 'CANCELLED'].includes(order.status)"><select v-model="receivedMethods[order.id]" :aria-label="`Forma de pagamento recebida do pedido ${order.order_code}`"><option value="CASH">Dinheiro</option><option value="CARD">Cartão</option><option value="TRANSFER">Transferência</option><option value="OTHER">Outro</option></select><button class="button small primary" :disabled="busyId === order.id" @click="markPaid(order)"><Check :size="15" /> Marcar pago</button></template><button v-for="action in next[order.status] ?? []" :key="action.status" class="button small primary" :disabled="busyId === order.id" @click="changeStatus(order, action.status)">{{ action.label }}</button></div>
      </article>
    </div>
  </section>
</template>
