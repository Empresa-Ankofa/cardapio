<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink, RouterView, useRouter } from 'vue-router'
import { LayoutDashboard, Utensils, ChartNoAxesColumnIncreasing, ClipboardList, LogOut, Leaf, ShoppingBag, Users } from '@lucide/vue'
import { session, endSession } from '../services/session'
import { send } from '../services/api'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import ProfileSettings from '../components/ProfileSettings.vue'
const router = useRouter()
const profileSettings = ref<InstanceType<typeof ProfileSettings> | null>(null)
const logoutDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
async function logout() {
  const confirmed = await logoutDialog.value?.open('Terminar sessão?', 'Queres mesmo sair da tua conta?', 'Terminar sessão')
  if (!confirmed) return
  void send('/auth/logout', 'POST').catch(() => {})
  endSession()
  await router.push('/login')
}
</script>
<template>
  <div class="workspace-shell">
    <ConfirmDialog ref="logoutDialog" />
    <aside class="sidebar">
      <RouterLink to="/app" class="brand"><span class="brand-mark"><Leaf :size="19" /></span><span>cardá<span class="brand-light">pio</span></span></RouterLink>
      <p class="nav-label">ESPAÇO DE TRABALHO</p>
      <nav>
        <template v-if="session.user?.role === 'OWNER'">
          <RouterLink to="/app" exact-active-class="active"><LayoutDashboard :size="18" /> Visão geral</RouterLink>
          <RouterLink to="/app/menus" active-class="active"><Utensils :size="18" /> Os meus menus</RouterLink>
          <RouterLink to="/app/plans" active-class="active"><ChartNoAxesColumnIncreasing :size="18" /> Planos</RouterLink>
          <RouterLink to="/app/requests" active-class="active"><ClipboardList :size="18" /> Solicitações</RouterLink>
          <RouterLink to="/app/team" active-class="active"><Users :size="18" /> Equipa</RouterLink>
        </template>
        <RouterLink to="/app/orders" active-class="active"><ShoppingBag :size="18" /> Pedidos</RouterLink>
      </nav>
      <div class="sidebar-bottom"><div class="user-mini"><ProfileSettings ref="profileSettings" /><button class="user-mini-details" type="button" aria-label="Abrir o meu perfil" @click="profileSettings?.open()"><b>{{ session.user?.name }}</b><small>{{ session.user?.role === 'OWNER' ? 'Proprietário' : 'Funcionário' }}</small></button></div><button class="icon-button" title="Terminar sessão" @click="logout"><LogOut :size="17" /></button></div>
    </aside>
    <main class="main-area"><header class="topbar"><span class="eyebrow">A SUA MESA DIGITAL</span><div class="topbar-right"><span class="online-dot"></span> Conta ativa<span class="mobile-profile-settings"><ProfileSettings /></span><button class="mobile-logout icon-button" title="Terminar sessão" @click="logout"><LogOut :size="17" /></button></div></header><RouterView /></main>
  </div>
</template>
