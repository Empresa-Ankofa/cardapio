<script setup lang="ts">
import { ref } from 'vue'
import { ImagePlus, X } from '@lucide/vue'
import { api, uploadFile } from '../services/api'
import { feedback } from '../services/feedback'
import { session } from '../services/session'

const opened = ref(false)
const companyName = ref('')
const busy = ref(false)
function open() {
  companyName.value = session.user?.company_name ?? session.user?.name ?? ''
  opened.value = true
}
async function saveCompany() {
  busy.value = true
  try {
    const result = await api<{ company_name: string }>('/auth/profile', {
      method: 'PATCH', body: JSON.stringify({ company_name: companyName.value.trim() }),
    })
    if (session.user) session.user.company_name = result.company_name
    void feedback.success('Nome da empresa atualizado')
  } catch (error) { void feedback.error('Não foi possível guardar', (error as Error).message) }
  finally { busy.value = false }
}
async function uploadImage(event: Event, kind: 'profile' | 'logo') {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  busy.value = true
  try {
    const path = kind === 'profile' ? '/uploads/profile' : '/uploads/company-logo'
    const result = await uploadFile<{ url: string }>(path, file)
    if (session.user && kind === 'profile') session.user.avatar_url = result.url
    if (session.user && kind === 'logo') session.user.company_logo_url = result.url
    void feedback.success(kind === 'profile' ? 'Foto de perfil atualizada' : 'Logótipo da empresa atualizado')
  } catch (error) { void feedback.error('Não foi possível carregar a imagem', (error as Error).message) }
  finally { busy.value = false; input.value = '' }
}
</script>
<template>
  <button class="avatar profile-avatar-trigger" type="button" title="Gerir perfil e identidade da empresa" @click="open">
    <img v-if="session.user?.avatar_url" :src="session.user.avatar_url" alt="Foto de perfil" />
    <span v-else>{{ session.user?.name?.slice(0, 1).toUpperCase() }}</span>
    <ImagePlus class="avatar-edit-icon" :size="13" />
  </button>
  <div v-if="opened" class="modal-backdrop" @click.self="opened = false">
    <section class="profile-dialog" role="dialog" aria-modal="true" aria-labelledby="profile-dialog-title">
      <button class="icon-button close-modal" type="button" aria-label="Fechar" @click="opened = false"><X :size="18" /></button>
      <span class="kicker">IDENTIDADE DA CONTA</span><h2 id="profile-dialog-title">Perfil e empresa</h2>
      <form class="profile-form" @submit.prevent="saveCompany">
        <label v-if="session.user?.role === 'OWNER'">Nome da empresa ou restaurante<input v-model.trim="companyName" required minlength="2" maxlength="160" /></label>
        <div class="profile-image-grid">
          <div class="profile-image-card"><span class="profile-preview"><img v-if="session.user?.avatar_url" :src="session.user.avatar_url" alt="" /><span v-else>{{ session.user?.name?.slice(0, 1).toUpperCase() }}</span></span><b>Foto do perfil</b><label class="button small outline file-button">Escolher imagem<input type="file" accept="image/png,image/jpeg,image/webp" :disabled="busy" @change="uploadImage($event, 'profile')" /></label></div>
          <div v-if="session.user?.role === 'OWNER'" class="profile-image-card"><span class="profile-preview logo-preview"><img v-if="session.user.company_logo_url" :src="session.user.company_logo_url" alt="" /><ImagePlus v-else :size="20" /></span><b>Logótipo da empresa</b><label class="button small outline file-button">Escolher imagem<input type="file" accept="image/png,image/jpeg,image/webp" :disabled="busy" @change="uploadImage($event, 'logo')" /></label></div>
        </div>
        <p class="profile-hint">PNG, JPEG ou WebP · até 5 MB. O logótipo aparece nos cardápios públicos.</p>
        <button v-if="session.user?.role === 'OWNER'" class="button primary full" :disabled="busy">{{ busy ? 'A guardar…' : 'Guardar nome da empresa' }}</button>
      </form>
    </section>
  </div>
</template>
