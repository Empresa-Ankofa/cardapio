<script setup lang="ts">
import { RouterLink, RouterView, useRouter } from 'vue-router'
import { LayoutDashboard, Users, Tags, ClipboardList, LogOut, ShieldCheck } from '@lucide/vue'
import { session, endSession } from '../services/session'
import ProfileSettings from '../components/ProfileSettings.vue'
const router = useRouter()
function logout() { endSession(); router.push('/login') }
</script>
<template>
  <div class="workspace-shell admin-shell"><aside class="sidebar"><RouterLink to="/admin" class="brand"><span class="brand-mark admin-mark"><ShieldCheck :size="19" /></span><span>mesa<span class="brand-light">verde</span></span></RouterLink><p class="nav-label">ADMINISTRAÇÃO</p><nav><RouterLink to="/admin" exact-active-class="active"><LayoutDashboard :size="18" /> Painel</RouterLink><RouterLink to="/admin/users" active-class="active"><Users :size="18" /> Utilizadores</RouterLink><RouterLink to="/admin/plans" active-class="active"><Tags :size="18" /> Planos</RouterLink><RouterLink to="/admin/requests" active-class="active"><ClipboardList :size="18" /> Solicitações</RouterLink></nav><div class="sidebar-bottom"><div class="user-mini"><ProfileSettings /><span><b>{{ session.user?.name }}</b><small>Administração</small></span></div><button class="icon-button" title="Terminar sessão" @click="logout"><LogOut :size="17" /></button></div></aside><main class="main-area"><header class="topbar"><span class="eyebrow">CENTRO DE CONTROLO</span><div class="topbar-right"><span class="admin-chip"><ShieldCheck :size="14" /> ADMIN</span><span class="mobile-profile-settings"><ProfileSettings /></span><button class="mobile-logout icon-button" title="Terminar sessão" @click="logout"><LogOut :size="17" /></button></div></header><RouterView /></main></div>
</template>
