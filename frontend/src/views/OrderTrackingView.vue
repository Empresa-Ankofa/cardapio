<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Copy, Printer, RefreshCw, Utensils } from '@lucide/vue'
import { useRoute } from 'vue-router'
import { api } from '../services/api'

interface TrackedOrder {
  order_code: string; menu_name: string; customer_name: string; fulfillment: 'PICKUP' | 'DELIVERY' | 'DINE_IN'; table_reference?: string | null
  payment_type: 'TRANSFER' | 'CASH' | 'POSTPAID'; payment_status: 'UNPAID' | 'PAID'; paid_method?: string | null; payment_method_label?: string | null
  total: string; currency: string; status: string; rejection_reason?: string | null; created_at: string
  company_name?: string; items: { item_name: string; unit_price: string; quantity: number; line_total: string }[]
}
const route = useRoute()
const order = ref<TrackedOrder | null>(null)
const error = ref('')
const loading = ref(true)
const labels: Record<string, string> = { PENDING: 'A aguardar análise do comprovativo', APPROVED: 'Pagamento validado', REJECTED: 'Pedido rejeitado', PREPARING: 'Em preparação', READY: 'Pronto para levantamento', COMPLETED: 'Concluído', CANCELLED: 'Cancelado' }
const statusLabel = computed(() => {
  if (!order.value) return ''
  if (order.value.payment_type !== 'TRANSFER' && order.value.status === 'PENDING') return 'A aguardar confirmação do restaurante'
  if (order.value.payment_type !== 'TRANSFER' && order.value.status === 'APPROVED') return 'Encomenda confirmada'
  return labels[order.value.status] ?? order.value.status
})
function money(value: string | number) { return new Intl.NumberFormat('pt-AO', { style: 'currency', currency: order.value?.currency ?? 'AOA', maximumFractionDigits: 2 }).format(Number(value)) }
function date(value: string) { return new Intl.DateTimeFormat('pt-AO', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) }
function printOrder() { window.print() }
async function refreshOrder() {
  try { order.value = await api<TrackedOrder>(`/public/orders/${encodeURIComponent(String(route.params.token))}`); error.value = '' }
  catch (cause) { error.value = (cause as Error).message }
}
async function copyCode() {
  if (!order.value) return
  try { await navigator.clipboard.writeText(order.value.order_code) }
  catch { error.value = 'Não foi possível copiar a referência. Podes selecionar o código manualmente.' }
}
onMounted(async () => {
  try { order.value = await api<TrackedOrder>(`/public/orders/${encodeURIComponent(String(route.params.token))}`) }
  catch (cause) { error.value = (cause as Error).message }
  finally { loading.value = false }
})
</script>
<template>
  <main class="tracking-page">
    <header class="tracking-brand"><a href="/" aria-label="Cardápio"><Utensils :size="18" /> Cardápio</a><button v-if="order" class="icon-button print-order" title="Imprimir ou guardar em PDF" aria-label="Imprimir ou guardar em PDF" @click="printOrder"><Printer :size="17" /></button></header>
    <section v-if="loading" class="tracking-panel"><p class="muted">A consultar o pedido…</p></section>
    <section v-else-if="error || !order" class="tracking-panel"><span class="kicker">ACOMPANHAMENTO</span><h1>Não foi possível encontrar o pedido.</h1><p>{{ error }}</p></section>
    <section v-else class="tracking-panel">
      <span class="kicker">{{ order.company_name || 'PEDIDO DO RESTAURANTE' }}</span><div class="tracking-title"><h1>Pedido {{ order.order_code }}</h1><button class="icon-button" title="Copiar referência" aria-label="Copiar referência" @click="copyCode"><Copy :size="16" /></button><button class="icon-button" title="Atualizar estado" aria-label="Atualizar estado" @click="refreshOrder"><RefreshCw :size="16" /></button></div>
      <p class="tracking-status" :class="order.status.toLowerCase()">{{ statusLabel }}</p>
      <p class="tracking-hint">Guarda esta referência. Podes mostrar este ecrã no balcão ou imprimir/guardar em PDF.</p>
      <div class="tracking-meta"><span><small>Pedido</small><b>{{ order.menu_name }}</b></span><span><small>Receção</small><b>{{ order.fulfillment === 'DINE_IN' ? `Consumo no restaurante · Mesa ${order.table_reference}` : order.fulfillment === 'DELIVERY' ? 'Entrega' : 'Levantamento no restaurante' }}</b></span><span><small>Pagamento</small><b>{{ order.payment_status === 'PAID' ? `Pago · ${{ CASH: 'Dinheiro', CARD: 'Cartão', TRANSFER: 'Transferência', OTHER: 'Outro' }[order.paid_method ?? 'OTHER']}` : `${order.payment_method_label || 'Por pagar'} · Por pagar` }}</b></span><span><small>Enviado</small><b>{{ date(order.created_at) }}</b></span></div>
      <div class="tracking-items"><div v-for="item in order.items" :key="`${item.item_name}-${item.quantity}`"><span>{{ item.quantity }} × {{ item.item_name }}</span><b>{{ money(item.line_total) }}</b></div><strong><span>Total</span><span>{{ money(order.total) }}</span></strong></div>
      <p v-if="order.status === 'PENDING'" class="tracking-next">{{ order.payment_type === 'CASH' ? 'O restaurante está a analisar a tua encomenda. Atualiza esta página mais tarde para veres o estado.' : 'O restaurante está a analisar o comprovativo. Atualiza esta página mais tarde para veres o estado.' }}</p>
      <p v-if="order.status === 'REJECTED'" class="form-error">Motivo indicado pelo restaurante: {{ order.rejection_reason }}</p>
      <p v-if="order.status === 'READY'" class="tracking-next">O teu pedido está pronto. Apresenta a referência no balcão.</p>
      <button class="button primary full print-screen" @click="printOrder"><Printer :size="16" /> Imprimir / guardar em PDF</button>
    </section>
  </main>
</template>
