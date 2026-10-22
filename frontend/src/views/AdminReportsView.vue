<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { Activity, BarChart3, CalendarDays, Printer, RefreshCw, ShieldCheck, Store, Users } from '@lucide/vue'
import { api } from '../services/api'
import { session } from '../services/session'
interface Report {
  period: 'day' | 'month' | 'year'; date: string; start_date: string
  accounts: { role: string; status: string; total: number }[]
  menus: { total: number; published: number }
  orders: { currency: string; status: string; total: number; revenue: number }[]
  upgrades: { currency: string | null; status: string; total: number; revenue: number }[]
  audit_actions: { action: string; entity_type: string; outcome: string; total: number }[]
  top_restaurants: { owner_id: number; restaurant_owner: string; company_name?: string; orders_count: number; revenue: number; currency: string }[]
  platform_staff: { id: number; name: string; actions: number; failed_actions: number }[]
}
const period = ref<'day' | 'month' | 'year'>('month')
const selectedDate = ref(localDate())
const report = ref<Report | null>(null)
const loading = ref(true)
const error = ref('')
const printedAt = ref('')
const owners = computed(() => report.value?.accounts.filter(row => row.role === 'OWNER').reduce((total, row) => total + Number(row.total), 0) ?? 0)
const activeUsers = computed(() => report.value?.accounts.filter(row => row.status === 'ACTIVE').reduce((total, row) => total + Number(row.total), 0) ?? 0)
const registeredAccounts = computed(() => report.value?.accounts.reduce((total, row) => total + Number(row.total), 0) ?? 0)
const auditTotal = computed(() => report.value?.audit_actions.reduce((total, row) => total + Number(row.total), 0) ?? 0)
function localDate() {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
function money(value: number, currency: string) {
  return new Intl.NumberFormat('pt-AO', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value)
}
function dateLabel() {
  const date = new Date(`${selectedDate.value}T00:00:00`)
  return period.value === 'year' ? new Intl.DateTimeFormat('pt-AO', { year: 'numeric' }).format(date)
    : period.value === 'month' ? new Intl.DateTimeFormat('pt-AO', { month: 'long', year: 'numeric' }).format(date)
      : new Intl.DateTimeFormat('pt-AO', { dateStyle: 'full' }).format(date)
}
async function load() {
  loading.value = true
  error.value = ''
  try { report.value = await api<Report>(`/admin/reports?period=${period.value}&date=${selectedDate.value}`) }
  catch (cause) { error.value = (cause as Error).message }
  finally { loading.value = false }
}
function printReport() {
  printedAt.value = new Intl.DateTimeFormat('pt-AO', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date())
  void nextTick(() => window.print())
}
onMounted(load)
</script>
<template>
  <section class="page-content admin-content platform-report-printable">
    <header class="platform-report-print-header"><span class="platform-report-mark"><ShieldCheck :size="22" /></span><div><b>Cardápio · Administração da plataforma</b><span>Relatório global de funcionamento e receita</span><span>Período: {{ dateLabel() }}</span><span>Impresso em {{ printedAt }} por {{ session.user?.name ?? 'Administrador' }}</span></div></header>
    <div class="page-title-row admin-report-screen-only"><div><span class="kicker">SAÚDE DA PLATAFORMA</span><h1>Relatórios globais</h1><p class="muted">Contas, atividade, restaurantes e receita no período.</p></div><div class="report-toolbar"><button class="icon-button" aria-label="Atualizar relatório" title="Atualizar relatório" @click="load"><RefreshCw :size="17" /></button><button class="button outline" :disabled="loading || !report" @click="printReport"><Printer :size="16" /> Imprimir / guardar PDF</button></div></div>
    <div class="report-controls"><div class="report-period-tabs" role="group" aria-label="Período"><button v-for="item in [{ id: 'day', label: 'Dia' }, { id: 'month', label: 'Mês' }, { id: 'year', label: 'Ano' }]" :key="item.id" :class="{ selected: period === item.id }" :aria-pressed="period === item.id" @click="period = item.id as 'day' | 'month' | 'year'; load()">{{ item.label }}</button></div><label class="report-date"><CalendarDays :size="16" /><span class="sr-only">Escolher data</span><input v-model="selectedDate" type="date" @change="load" /></label><b class="report-range">{{ dateLabel() }}</b></div>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p><div v-if="loading" class="loading-state">A preparar relatório…</div>
  <div v-else-if="report">
      <div class="admin-metric-grid platform-report-metrics"><article class="admin-metric"><span><Users :size="18" /> CONTAS REGISTADAS</span><b>{{ registeredAccounts }}</b><small>{{ activeUsers }} ativas · {{ owners }} restaurantes</small></article><article class="admin-metric"><span><Store :size="18" /> MENUS PUBLICADOS</span><b>{{ report.menus.published ?? 0 }}</b><small>{{ report.menus.total ?? 0 }} menus criados no período</small></article><article class="admin-metric"><span><BarChart3 :size="18" /> PEDIDOS</span><b>{{ report.orders.reduce((sum, row) => sum + Number(row.total), 0) }}</b><small>{{ report.upgrades.reduce((sum, row) => sum + Number(row.total), 0) }} solicitações de upgrade</small></article><article class="admin-metric"><span><Activity :size="18" /> INTERAÇÕES</span><b>{{ auditTotal }}</b><small>Ações registadas no período</small></article></div>
      <div class="platform-revenue-grid"><section class="report-section"><div class="section-heading"><div><span class="kicker">RESTAURANTES</span><h2>Vendas de pedidos</h2></div></div><div class="table-wrap"><table><thead><tr><th>MOEDA</th><th>PEDIDOS</th><th>RECEITA CONFIRMADA</th></tr></thead><tbody><tr v-for="row in report.orders" :key="`${row.currency}-${row.status}`"><td>{{ row.currency }}</td><td>{{ row.total }}</td><td>{{ money(Number(row.revenue), row.currency) }}</td></tr></tbody></table></div></section><section class="report-section"><div class="section-heading"><div><span class="kicker">PLATAFORMA</span><h2>Receita de upgrades</h2></div></div><div v-if="report.upgrades.length" class="table-wrap"><table><thead><tr><th>MOEDA</th><th>PEDIDOS</th><th>APROVADOS</th><th>RECEITA</th></tr></thead><tbody><tr v-for="row in report.upgrades" :key="`${row.currency}-${row.status}`"><td>{{ row.currency ?? '—' }}</td><td>{{ row.total }}</td><td>{{ row.status === 'APPROVED' ? row.total : 0 }}</td><td>{{ row.currency ? money(Number(row.revenue), row.currency) : '—' }}</td></tr></tbody></table></div><p v-else class="report-empty">Sem solicitações no período.</p></section></div>
      <div class="platform-revenue-grid"><section class="report-section"><div class="section-heading"><div><span class="kicker">ATIVIDADE</span><h2>Ações mais frequentes</h2></div></div><div v-if="report.audit_actions.length" class="table-wrap"><table><thead><tr><th>AÇÃO</th><th>ALVO</th><th>RESULTADO</th><th>TOTAL</th></tr></thead><tbody><tr v-for="row in report.audit_actions" :key="`${row.action}-${row.outcome}`"><td>{{ row.action }}</td><td>{{ row.entity_type }}</td><td>{{ row.outcome === 'SUCCESS' ? 'Sucesso' : 'Falha' }}</td><td>{{ row.total }}</td></tr></tbody></table></div><p v-else class="report-empty">Sem ações registadas no período.</p></section><section class="report-section"><div class="section-heading"><div><span class="kicker">MAIS MOVIMENTO</span><h2>Restaurantes</h2></div></div><div v-if="report.top_restaurants.length" class="table-wrap"><table><thead><tr><th>RESTAURANTE</th><th>PEDIDOS</th><th>RECEITA</th></tr></thead><tbody><tr v-for="row in report.top_restaurants" :key="row.owner_id"><td>{{ row.company_name || row.restaurant_owner }}</td><td>{{ row.orders_count }}</td><td>{{ money(Number(row.revenue), row.currency) }}</td></tr></tbody></table></div><p v-else class="report-empty">Sem pedidos neste período.</p></section></div>
      <section class="report-section top-products"><div class="section-heading"><div><span class="kicker">EQUIPA DA PLATAFORMA</span><h2>Atividade administrativa</h2></div></div><div v-if="report.platform_staff.length" class="table-wrap"><table><thead><tr><th>MEMBRO</th><th>AÇÕES</th><th>FALHAS</th></tr></thead><tbody><tr v-for="staff in report.platform_staff" :key="staff.id"><td>{{ staff.name || 'Membro removido' }}</td><td>{{ staff.actions }}</td><td>{{ staff.failed_actions }}</td></tr></tbody></table></div><p v-else class="report-empty">Sem ações de equipa no período.</p></section>
    </div>
  </section>
  </template>