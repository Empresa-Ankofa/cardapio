<script setup lang="ts">
import { RouterLink, RouterView, useRouter } from 'vue-router'
import { LayoutDashboard, Utensils, ChartNoAxesColumnIncreasing, ClipboardList, LogOut, Leaf } from '@lucide/vue'
import { session, endSession } from '../services/session'
import ProfileSettings from '../components/ProfileSettings.vue'
const router = useRouter()
function logout() { endSession(); router.push('/login') }
</script>
<template>
  <div class="workspace-shell">
    <aside class="sidebar">
      <RouterLink to="/app" class="brand"><span class="brand-mark"><Leaf :size="19" /></span><span>mesa<span class="brand-light">verde</span></span></RouterLink>
      <p class="nav-label">ESPAÇO DE TRABALHO</p>
      <nav>
        <RouterLink to="/app" exact-active-class="active"><LayoutDashboard :size="18" /> Visão geral</RouterLink>
        <RouterLink to="/app/menus" active-class="active"><Utensils :size="18" /> Os meus menus</RouterLink>
        <RouterLink to="/app/plans" active-class="active"><ChartNoAxesColumnIncreasing :size="18" /> Planos</RouterLink>
        <RouterLink to="/app/requests" active-class="active"><ClipboardList :size="18" /> Solicitações</RouterLink>
      </nav>
      <div class="sidebar-bottom"><div class="user-mini"><ProfileSettings /><span><b>{{ session.user?.name }}</b><small>Proprietário</small></span></div><button class="icon-button" title="Terminar sessão" @click="logout"><LogOut :size="17" /></button></div>
    </aside>
    <main class="main-area"><header class="topbar"><span class="eyebrow">A SUA MESA DIGITAL</span><div class="topbar-right"><span class="online-dot"></span> Conta ativa<span class="mobile-profile-settings"><ProfileSettings /></span><button class="mobile-logout icon-button" title="Terminar sessão" @click="logout"><LogOut :size="17" /></button></div></header><RouterView /></main>
  </div>
</template>
