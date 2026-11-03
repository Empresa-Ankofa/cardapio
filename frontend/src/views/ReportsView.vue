<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { BarChart3, CalendarDays, Printer, RefreshCw, ShoppingBag, TrendingUp, Users } from '@lucide/vue'
import { api } from '../services/api'
import { session } from '../services/session'

interface Report {
  period: 'day' | 'month' | 'year'
  date: string
  start_date: string
  summary: { orders_total: number; status_counts: Record<string, number>; revenue_by_currency: Record<string, number> }
  series: { bucket: string; currency: string; order_count: number; revenue: number }[]
  top_items: { item_name: string; quantity: number; total: number; currency: string }[]
  payment_breakdown: { payment_type: 'TRANSFER' | 'CASH' | 'POSTPAID'; paid_method: 'CASH' | 'CARD' | 'TRANSFER' | 'OTHER' | null; currency: string; order_count: number; total: number | string }[]
}
interface StaffActivity {
  period: 'day' | 'month' | 'year'; date: string; start_date: string
  employees: { id: number; name: string; total_actions: number; successful_actions: number; failed_actions: number; last_activity: string | null }[]
  events: { employee_id: number; employee_name: string; action: string; entity_type: string; entity_id: string | null; outcome: 'SUCCESS' | 'FAILURE'; http_status: number; created_at: string }[]
}
interface StaffSelection { id: number; name: string; email: string }
function isRestaurantManagerRole(role?: string) { return role === 'OWNER' || role === 'MANAGER' }
const period = ref<'day' | 'month' | 'year'>('day')
const selectedDate = ref(localDate())
const report = ref<Report | null>(null)
const activity = ref<StaffActivity | null>(null)
const staffMembers = ref<StaffSelection[]>([])
const viewMode = ref<'business' | 'staff'>(session.user?.role === 'STAFF' && !session.user.can_view_reports ? 'staff' : 'business')
const selectedEmployee = ref('all')
const printedAt = ref('')
const loading = ref(true)
const error = ref('')
const canViewBusinessReport = computed(() => isRestaurantManagerRole(session.user?.role) || Boolean(session.user?.can_view_reports))
const revenue = computed(() => Object.entries(report.value?.summary.revenue_by_currency ?? {}))
const statusCounts = computed(() => report.value?.summary.status_counts ?? {})
const filteredEmployeeName = computed(() => selectedEmployee.value === 'all'
  ? 'Toda a equipa'
  : activity.value?.employees.find(employee => employee.id === Number(selectedEmployee.value))?.name ?? 'Funcionário selecionado')
const printedBy = computed(() => session.user?.name ?? 'Utilizador')
const reportTitle = computed(() => viewMode.value === 'business'
  ? 'Relatório de pedidos e vendas'
  : `Atividade da equipa · ${session.user?.role === 'STAFF' ? 'Meu relatório' : filteredEmployeeName.value}`)
const statuses = [
  { id: 'PENDING', label: 'A aguardar análise' }, { id: 'APPROVED', label: 'Pagamento validado' },
  { id: 'PREPARING', label: 'Em preparação' }, { id: 'READY', label: 'Prontos' },
  { id: 'COMPLETED', label: 'Concluídos' }, { id: 'REJECTED', label: 'Rejeitados' }, { id: 'CANCELLED', label: 'Cancelados' },
]
function localDate() {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
function money(value: string | number, currency: string) {
  return new Intl.NumberFormat('pt-AO', { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(value))
}
function paymentTypeLabel(type: Report['payment_breakdown'][number]['payment_type']) {
  return type === 'POSTPAID' ? 'Pós-pago no restaurante' : type === 'CASH' ? 'Dinheiro na entrega/levantamento' : 'Transferência'
}
function paidMethodLabel(method: Report['payment_breakdown'][number]['paid_method']) {
  return method === 'CARD' ? 'Cartão' : method === 'TRANSFER' ? 'Transferência' : method === 'CASH' ? 'Dinheiro' : 'Outro'
}
function dateLabel() {
  const date = new Date(`${selectedDate.value}T00:00:00`)
  return period.value === 'year'
    ? new Intl.DateTimeFormat('pt-AO', { year: 'numeric' }).format(date)
    : period.value === 'month'
      ? new Intl.DateTimeFormat('pt-AO', { month: 'long', year: 'numeric' }).format(date)
      : new Intl.DateTimeFormat('pt-AO', { dateStyle: 'full' }).format(date)
}
async function load() {
  loading.value = true
  error.value = ''
  console.log('📊 [Reports] Iniciando carregamento de relatório');
  console.log('📋 Parâmetros:', { viewMode: viewMode.value, period: period.value, selectedDate: selectedDate.value });
  try {
    if (viewMode.value === 'staff') {
      const employeeQuery = isRestaurantManagerRole(session.user?.role) && selectedEmployee.value !== 'all'
        ? `&employee_id=${encodeURIComponent(selectedEmployee.value)}` : ''
      console.log('👥 Carregando relatório de atividade da equipa');
      activity.value = await api<StaffActivity>(`/reports/staff-activity?period=${period.value}&date=${selectedDate.value}${employeeQuery}`)
      console.log('✅ Relatório de atividade carregado:', activity.value);
    } else {
      console.log('💰 Carregando relatório de pedidos e vendas');
      report.value = await api<Report>(`/reports?period=${period.value}&date=${selectedDate.value}`)
      console.log('✅ Relatório de vendas carregado:', report.value);
    }
  } catch (cause) { 
    console.error('❌ Erro ao carregar relatório:', cause);
    error.value = (cause as Error).message 
  }
  finally { loading.value = false }
}
function selectPeriod(value: 'day' | 'month' | 'year') { period.value = value; void load() }
function selectView(value: 'business' | 'staff') { viewMode.value = value; void load() }
async function loadStaff() {
  try { staffMembers.value = await api<StaffSelection[]>('/auth/staff') }
  catch (cause) { error.value = (cause as Error).message }
}
function printReport() {
  console.log('🖨️ [Print] Iniciando impressão do relatório');
  console.log('📄 Estado atual:', { 
    viewMode: viewMode.value, 
    hasReport: !!report.value, 
    hasActivity: !!activity.value,
    reportData: report.value,
    activityData: activity.value
  });
  
  if (!report.value && !activity.value) {
    console.error('❌ [Print] ERRO: Nenhum relatório carregado!');
    console.error('📊 report.value:', report.value);
    console.error('👥 activity.value:', activity.value);
    alert('Erro: Nenhum relatório disponível para imprimir. Carrega o relatório primeiro!');
    return;
  }
  
  try {
    printedAt.value = new Intl.DateTimeFormat('pt-AO', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date())
    console.log('⏰ Hora de impressão definida:', printedAt.value);
    console.log('🖨️ Chamando window.print()...');
    void nextTick(() => {
      console.log('✅ [Print] DOM atualizado, abrindo dialog de impressão');
      window.print()
      console.log('✅ [Print] window.print() executado com sucesso');
    })
  } catch (cause) {
    console.error('❌ [Print] ERRO durante impressão:', cause);
    alert(`Erro ao preparar impressão: ${(cause as Error).message}`);
  }
}
function formatDate(value: string | null) {
  return value ? new Intl.DateTimeFormat('pt-AO', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value)) : 'Sem atividade'
}
onMounted(() => {
  void load()
  if (isRestaurantManagerRole(session.user?.role)) void loadStaff()
})
</script>
<template>
  <section class="page-content report-printable">
    <header class="report-print-header">
      <img v-if="session.user?.company_logo_url" :src="session.user.company_logo_url" :alt="`Logótipo ${session.user.company_name ?? ''}`" />
      <span v-else class="report-print-mark">{{ (session.user?.company_name ?? 'R').slice(0, 1).toUpperCase() }}</span>
      <div><b>{{ session.user?.company_name || 'Restaurante' }}</b><span>{{ reportTitle }}</span><span>Período: {{ dateLabel() }}</span><span>Impresso em {{ printedAt }} por {{ printedBy }}</span></div>
    </header>
    <div class="page-title-row report-screen-only"><div><span class="kicker">DESEMPENHO DO RESTAURANTE</span><h1>Relatórios</h1><p class="muted">Pedidos, vendas confirmadas e atividade da equipa.</p></div><div class="report-toolbar"><button class="icon-button" title="Atualizar relatório" aria-label="Atualizar relatório" @click="load"><RefreshCw :size="17" /></button><button class="button outline" :disabled="loading || (!report && !activity)" @click="printReport"><Printer :size="16" /> Imprimir / guardar PDF</button></div></div>
    <div v-if="canViewBusinessReport" class="report-view-tabs report-screen-only" role="group" aria-label="Tipo de relatório"><button :class="{ selected: viewMode === 'business' }" :aria-pressed="viewMode === 'business'" @click="selectView('business')">Pedidos e vendas</button><button :class="{ selected: viewMode === 'staff' }" :aria-pressed="viewMode === 'staff'" @click="selectView('staff')"><Users :size="15" /> Atividade da equipa</button></div>
    <div class="report-controls report-screen-only"><div class="report-period-tabs" role="group" aria-label="Período do relatório"><button v-for="option in [{ id: 'day', label: 'Dia' }, { id: 'month', label: 'Mês' }, { id: 'year', label: 'Ano' }]" :key="option.id" :class="{ selected: period === option.id }" :aria-pressed="period === option.id" @click="selectPeriod(option.id as 'day' | 'month' | 'year')">{{ option.label }}</button></div><label class="report-date"><CalendarDays :size="16" /><span class="sr-only">Escolher data</span><input v-model="selectedDate" type="date" @change="load" /></label><label v-if="viewMode === 'staff' && isRestaurantManagerRole(session.user?.role)" class="report-employee-select"><span>Funcionário</span><select v-model="selectedEmployee" @change="load"><option value="all">Todos os funcionários</option><option v-for="member in staffMembers" :key="member.id" :value="String(member.id)">{{ member.name }}</option></select></label><b class="report-range">{{ dateLabel() }}</b></div>
    <p v-if="error" class="form-error report-screen-only" role="alert">{{ error }}</p>
    <div v-if="loading" class="loading-state report-screen-only">A preparar o relatório…</div>
    <template v-else-if="viewMode === 'business' && report">
      <div class="report-metrics"><article class="metric-card"><span class="metric-icon green"><ShoppingBag :size="18" /></span><small>PEDIDOS RECEBIDOS</small><strong>{{ report.summary.orders_total }}</strong><span class="metric-foot">No período selecionado</span></article><article class="metric-card"><span class="metric-icon gold"><CalendarDays :size="18" /></span><small>A AGUARDAR ANÁLISE</small><strong>{{ statusCounts.PENDING ?? 0 }}</strong><span class="metric-foot">Pedidos por confirmar</span></article><article class="metric-card"><span class="metric-icon rose"><BarChart3 :size="18" /></span><small>PEDIDOS CONCLUÍDOS</small><strong>{{ statusCounts.COMPLETED ?? 0 }}</strong><span class="metric-foot">Entregues ou levantados</span></article><article class="metric-card report-revenue"><span class="metric-icon green"><TrendingUp :size="18" /></span><small>PAGAMENTOS RECEBIDOS</small><strong v-if="revenue.length">{{ revenue.map(([currency, total]) => money(total, currency)).join(' · ') }}</strong><strong v-else>—</strong><span class="metric-foot">Só valores marcados como pagos</span></article></div>
      <section class="report-section"><div class="section-heading"><div><span class="kicker">RECEBIMENTOS</span><h2>Forma de pagamento</h2></div></div><div v-if="report.payment_breakdown.length" class="table-wrap"><table><thead><tr><th>TIPO DO PEDIDO</th><th>FORMA RECEBIDA</th><th>QUANTIDADE</th><th>TOTAL</th></tr></thead><tbody><tr v-for="(row, index) in report.payment_breakdown" :key="`${row.payment_type}-${row.paid_method}-${row.currency}-${index}`"><td>{{ paymentTypeLabel(row.payment_type) }}</td><td>{{ paidMethodLabel(row.paid_method) }}</td><td>{{ row.order_count }}</td><td>{{ money(row.total, row.currency) }}</td></tr></tbody></table></div><p v-else class="report-empty">Ainda não há pagamentos recebidos neste período.</p></section>
      <div class="report-columns"><section class="report-section"><div class="section-heading"><div><span class="kicker">MOVIMENTO</span><h2>Pedidos no período</h2></div></div><div v-if="report.series.length" class="table-wrap"><table><thead><tr><th>PERÍODO</th><th>MOEDA</th><th>PEDIDOS</th><th>VENDAS CONFIRMADAS</th></tr></thead><tbody><tr v-for="row in report.series" :key="`${row.bucket}-${row.currency}`"><td>{{ row.bucket }}</td><td>{{ row.currency }}</td><td>{{ row.order_count }}</td><td>{{ money(row.revenue, row.currency) }}</td></tr></tbody></table></div><p v-else class="report-empty">Sem pedidos neste período.</p></section><section class="report-section"><div class="section-heading"><div><span class="kicker">ESTADOS</span><h2>Situação dos pedidos</h2></div></div><div class="report-status-list"><div v-for="status in statuses" :key="status.id"><span>{{ status.label }}</span><b>{{ statusCounts[status.id] ?? 0 }}</b></div></div></section></div>
      <section class="report-section top-products"><div class="section-heading"><div><span class="kicker">MAIS PEDIDOS</span><h2>Produtos mais vendidos</h2></div></div><div v-if="report.top_items.length" class="table-wrap"><table><thead><tr><th>PRODUTO</th><th>QUANTIDADE</th><th>VALOR CONFIRMADO</th></tr></thead><tbody><tr v-for="item in report.top_items" :key="`${item.item_name}-${item.currency}`"><td>{{ item.item_name }}</td><td>{{ item.quantity }}</td><td>{{ money(item.total, item.currency) }}</td></tr></tbody></table></div><p v-else class="report-empty">Ainda não há vendas confirmadas neste período.</p></section>
    </template>
    <template v-else-if="viewMode === 'staff' && activity">
      <div class="report-metrics staff-report-metrics"><article class="metric-card"><span class="metric-icon green"><Users :size="18" /></span><small>{{ session.user?.role === 'STAFF' ? 'AS MINHAS AÇÕES' : 'FUNCIONÁRIOS COM ATIVIDADE' }}</small><strong>{{ session.user?.role === 'STAFF' ? activity.employees[0]?.total_actions ?? 0 : activity.employees.filter(member => member.total_actions > 0).length }}</strong><span class="metric-foot">No período selecionado</span></article><article class="metric-card"><span class="metric-icon gold"><BarChart3 :size="18" /></span><small>AÇÕES CONCLUÍDAS</small><strong>{{ activity.employees.reduce((sum, member) => sum + Number(member.successful_actions), 0) }}</strong><span class="metric-foot">Registadas com sucesso</span></article><article class="metric-card"><span class="metric-icon rose"><RefreshCw :size="18" /></span><small>AÇÕES COM ERRO</small><strong>{{ activity.employees.reduce((sum, member) => sum + Number(member.failed_actions), 0) }}</strong><span class="metric-foot">Pedidos que falharam</span></article></div>
      <section v-if="isRestaurantManagerRole(session.user?.role)" class="report-section staff-activity-section"><div class="section-heading"><div><span class="kicker">RESUMO DA EQUIPA</span><h2>{{ filteredEmployeeName }}</h2></div></div><div v-if="activity.employees.length" class="table-wrap"><table><thead><tr><th>FUNCIONÁRIO</th><th>AÇÕES</th><th>COM SUCESSO</th><th>COM ERRO</th><th>ÚLTIMA ATIVIDADE</th></tr></thead><tbody><tr v-for="member in activity.employees" :key="member.id"><td>{{ member.name }}</td><td>{{ member.total_actions }}</td><td>{{ member.successful_actions }}</td><td>{{ member.failed_actions }}</td><td>{{ formatDate(member.last_activity) }}</td></tr></tbody></table></div><p v-else class="report-empty">Não há funcionários registados neste restaurante.</p></section>
      <section class="report-section staff-activity-section"><div class="section-heading"><div><span class="kicker">HISTÓRICO DE AÇÕES</span><h2>{{ session.user?.role === 'STAFF' ? 'A minha atividade' : 'Atividade registada' }}</h2></div></div><div v-if="activity.events.length" class="table-wrap"><table><thead><tr><th v-if="isRestaurantManagerRole(session.user?.role) && selectedEmployee === 'all'">FUNCIONÁRIO</th><th>AÇÃO</th><th>ALVO</th><th>RESULTADO</th><th>DATA E HORA</th></tr></thead><tbody><tr v-for="(event, index) in activity.events" :key="`${event.employee_id}-${event.created_at}-${index}`"><td v-if="isRestaurantManagerRole(session.user?.role) && selectedEmployee === 'all'">{{ event.employee_name }}</td><td>{{ event.action }}</td><td>{{ event.entity_type }}{{ event.entity_id ? ` · ${event.entity_id}` : '' }}</td><td><span class="status-pill" :class="event.outcome === 'SUCCESS' ? 'approved' : 'rejected'">{{ event.outcome === 'SUCCESS' ? 'Concluída' : `Erro ${event.http_status}` }}</span></td><td>{{ formatDate(event.created_at) }}</td></tr></tbody></table></div><p v-else class="report-empty">Sem atividade registada neste período.</p></section>
    </template>
  </section>
</template>