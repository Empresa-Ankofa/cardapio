<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowRight, ArrowUpRight, Check, Plus, Utensils, Globe2, FileText, Sparkles } from '@lucide/vue'
import { api } from '../services/api'
import { session } from '../services/session'
import type { Menu, Subscription } from '../types'
const menus = ref<Menu[]>([])
const plan = ref<Subscription | null>(null)
const pending = ref(false)
const problem = ref('')
const canManageMenus = computed(() => session.user?.role === 'OWNER' || session.user?.role === 'MANAGER' || Boolean(session.user?.can_manage_menus))
const used = computed(() => Number(plan.value?.menus_used ?? menus.value.length))
const limitText = computed(() => plan.value?.max_menus == null ? 'Ilimitado' : `${used.value} de ${plan.value.max_menus}`)
const publishedMenu = computed(() => menus.value.find(menu => menu.is_published))
const guidedMenu = computed(() => publishedMenu.value ?? menus.value[0] ?? null)
// 4 = todos os passos concluídos (o QR já foi partilhado): o guia deixa de aparecer.
const guideStep = computed(() => !menus.value.length ? 0
  : publishedMenu.value ? (session.user?.qr_shared ? 4 : 3)
    : Number(guidedMenu.value?.product_count ?? 0) > 0 ? 2 : 1)
const greeting = computed(() => {
  const hour = new Date().getHours()
  return hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite'
})
const guideTitle = computed(() => [
  'Vamos criar o teu primeiro cardápio.',
  'Agora, vamos escolher o que servir.',
  'O cardápio está pronto para publicar.',
  'O teu cardápio está no ar.',
][guideStep.value])
const guideMessage = computed(() => [
  'Começa por dar um nome ao menu. Podes acrescentar os pratos a seguir.',
  `O menu “${guidedMenu.value?.name}” já está criado. Adiciona categorias, pratos e bebidas.`,
  'Revê o menu e publica-o quando estiver pronto para os teus clientes.',
  'Partilha o QR Code na mesa. Os clientes abrem o menu diretamente no telemóvel.',
][guideStep.value])
const guideAction = computed(() => [
  'Criar primeiro menu',
  'Adicionar pratos e bebidas',
  'Rever e publicar menu',
  'Gerar QR Code',
][guideStep.value])
const guideTarget = computed(() => guideStep.value === 0
  ? '/app/menus?new=1'
  : guideStep.value === 1
    ? `/app/menus/${guidedMenu.value?.id}/items`
    : guideStep.value === 2
      ? '/app/menus'
      : `/app/menus?qr=${guidedMenu.value?.id}`)
onMounted(async () => {
  pending.value = true
  try { [menus.value, plan.value] = await Promise.all([api<Menu[]>('/menus'), api<Subscription>('/subscription')]) }
  catch (error) { problem.value = error instanceof Error ? error.message : 'Falha ao carregar o painel.' }
  finally { pending.value = false }
})
</script>
<template>
  <section class="page-content">
    <div class="welcome-row"><div><span class="kicker">{{ new Date().toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase() }}</span><h1>{{ greeting }}, {{ session.user?.name?.split(' ')[0] }}.</h1><p class="muted">{{ menus.length ? 'Resumo do restaurante.' : canManageMenus ? 'Vamos preparar a tua primeira mesa digital.' : 'Ainda não há menus neste restaurante.' }}</p></div><RouterLink v-if="canManageMenus && menus.length" class="button outline" to="/app/menus"><Plus :size="17" /> Criar outro menu</RouterLink></div>
    <p v-if="problem" class="form-error">{{ problem }}</p>
    <div class="metric-grid">
      <RouterLink v-if="canManageMenus" to="/app/menus?status=all" class="metric-card metric-card-link"><span class="metric-icon green"><Utensils :size="19" /></span><small>MENUS CRIADOS</small><strong>{{ pending ? '—' : menus.length }}</strong><span class="metric-foot">{{ limitText }} utilizados no plano</span></RouterLink>
      <article v-else class="metric-card"><span class="metric-icon green"><Utensils :size="19" /></span><small>MENUS CRIADOS</small><strong>{{ pending ? '—' : menus.length }}</strong><span class="metric-foot">No restaurante</span></article>
      <RouterLink v-if="canManageMenus" to="/app/menus?status=published" class="metric-card metric-card-link"><span class="metric-icon gold"><Globe2 :size="19" /></span><small>PUBLICADOS</small><strong>{{ pending ? '—' : menus.filter(menu => menu.is_published).length }}</strong><span class="metric-foot">Visíveis aos teus clientes</span></RouterLink>
      <article v-else class="metric-card"><span class="metric-icon gold"><Globe2 :size="19" /></span><small>PUBLICADOS</small><strong>{{ pending ? '—' : menus.filter(menu => menu.is_published).length }}</strong><span class="metric-foot">Visíveis aos clientes</span></article>
      <RouterLink v-if="canManageMenus" to="/app/menus?status=draft" class="metric-card metric-card-link"><span class="metric-icon rose"><FileText :size="19" /></span><small>EM RASCUNHO</small><strong>{{ pending ? '—' : menus.filter(menu => !menu.is_published).length }}</strong><span class="metric-foot">Prontos para preparar</span></RouterLink>
      <article v-else class="metric-card"><span class="metric-icon rose"><FileText :size="19" /></span><small>EM RASCUNHO</small><strong>{{ pending ? '—' : menus.filter(menu => !menu.is_published).length }}</strong><span class="metric-foot">A preparar</span></article>
      <RouterLink v-if="session.user?.role === 'OWNER'" to="/app/plans" class="metric-card metric-card-link plan-metric"><span class="metric-icon green"><Sparkles :size="19" /></span><small>PLANO ATUAL</small><strong>{{ plan?.name ?? '—' }}</strong><span class="metric-foot">{{ plan?.price ? `${plan.price} ${plan.currency} / mês` : 'Sem custo mensal' }}</span></RouterLink>
    </div>
    <section v-if="session.user?.role === 'OWNER' && !pending && !problem && guideStep < 4" class="onboarding-guide" :class="{ 'guide-complete': guideStep === 3 }" aria-labelledby="guide-title">
      <div class="guide-intro"><span class="kicker">{{ guideStep === 3 ? 'PRIMEIRO MENU PUBLICADO' : `PRIMEIROS PASSOS · ${guideStep + 1} DE 4` }}</span><h2 id="guide-title">{{ guideTitle }}</h2><p>{{ guideMessage }}</p></div>
      <ol class="guide-steps" aria-label="Progresso de configuração">
        <li v-for="(step, index) in ['Criar menu', 'Adicionar produtos', 'Publicar', 'Partilhar QR']" :key="step" :class="{ complete: index < guideStep, current: index === guideStep }"><span class="guide-step-mark"><Check v-if="index < guideStep" :size="13" />{{ index >= guideStep ? index + 1 : '' }}</span><span>{{ step }}</span></li>
      </ol>
      <RouterLink class="button primary guide-action" :to="guideTarget">{{ guideAction }} <ArrowRight :size="16" /></RouterLink>
    </section>
    <div class="section-heading"><div><span class="kicker">A SUA COZINHA</span><h2>Menus recentes</h2></div><RouterLink v-if="canManageMenus" to="/app/menus" class="text-link">Ver todos <ArrowUpRight :size="16" /></RouterLink></div>
    <div v-if="!pending && menus.length" class="recent-list"><template v-for="menu in menus.slice(0, 4)" :key="menu.id"><RouterLink v-if="canManageMenus" :to="`/app/menus/${menu.id}/items`" class="recent-row"><span class="menu-thumb"><img v-if="menu.cover_url" :src="menu.cover_url" :alt="''" /><Utensils v-else :size="18" /></span><span class="recent-info"><b>{{ menu.name }}</b><small>{{ menu.product_count ?? 0 }} produtos · /m/{{ menu.slug }}</small></span><span class="status-pill" :class="menu.is_published ? 'published' : 'draft'">{{ menu.is_published ? 'Publicado' : 'Rascunho' }}</span><ArrowUpRight :size="17" class="row-arrow" /></RouterLink><article v-else class="recent-row"><span class="menu-thumb"><img v-if="menu.cover_url" :src="menu.cover_url" :alt="''" /><Utensils v-else :size="18" /></span><span class="recent-info"><b>{{ menu.name }}</b><small>{{ menu.product_count ?? 0 }} produtos · /m/{{ menu.slug }}</small></span><span class="status-pill" :class="menu.is_published ? 'published' : 'draft'">{{ menu.is_published ? 'Publicado' : 'Rascunho' }}</span></article></template></div>
  </section>
</template>
