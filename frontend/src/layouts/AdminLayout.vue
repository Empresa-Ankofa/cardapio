<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink, RouterView, useRouter } from 'vue-router'
import { Activity, LayoutDashboard, Users, Tags, ClipboardList, LogOut, ShieldCheck } from '@lucide/vue'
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
  <div class="workspace-shell admin-shell"><ConfirmDialog ref="logoutDialog" /><aside class="sidebar"><RouterLink to="/admin" class="brand"><span class="brand-mark admin-mark"><ShieldCheck :size="19" /></span><span>cardá<span class="brand-light">pio</span></span></RouterLink><p class="nav-label">ADMINISTRAÇÃO</p><nav><RouterLink to="/admin" exact-active-class="active"><LayoutDashboard :size="18" /> Painel</RouterLink><RouterLink to="/admin/users" active-class="active"><Users :size="18" /> Utilizadores</RouterLink><RouterLink to="/admin/plans" active-class="active"><Tags :size="18" /> Planos</RouterLink><RouterLink to="/admin/requests" active-class="active"><ClipboardList :size="18" /> Solicitações</RouterLink><RouterLink to="/admin/activity" active-class="active"><Activity :size="18" /> Atividade</RouterLink></nav><div class="sidebar-bottom"><div class="user-mini"><ProfileSettings ref="profileSettings" /><button class="user-mini-details" type="button" aria-label="Abrir o meu perfil" @click="profileSettings?.open()"><b>{{ session.user?.name }}</b><small>Administração</small></button></div><button class="icon-button" title="Terminar sessão" @click="logout"><LogOut :size="17" /></button></div></aside><main class="main-area"><header class="topbar"><span class="eyebrow">CENTRO DE CONTROLO</span><div class="topbar-right"><span class="admin-chip"><ShieldCheck :size="14" /> ADMIN</span><span class="mobile-profile-settings"><ProfileSettings /></span><button class="mobile-logout icon-button" title="Terminar sessão" @click="logout"><LogOut :size="17" /></button></div></header><RouterView /></main></div>
</template>
