<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../services/api'
import { beginSession } from '../services/session'
import type { User } from '../types'
const route = useRoute()
const router = useRouter()
const token = computed(() => String(route.query.token ?? ''))
const name = ref('')
const password = ref('')
const busy = ref(false)
const error = ref('')
async function accept() {
  busy.value = true
  error.value = ''
  try {
    const result = await api<{ user: User; accessToken: string }>('/auth/staff/accept', {
      method: 'POST', body: JSON.stringify({ token: token.value, name: name.value.trim(), password: password.value }),
    })
    beginSession(result.accessToken, result.user)
    await router.replace('/app/orders')
  } catch (cause) { error.value = (cause as Error).message }
  finally { busy.value = false }
}
</script>
<template>
  <main class="confirm-email-page"><section class="confirm-email-panel">
    <a class="mobile-brand" href="/"><span class="brand-mark">C</span><b>cardá<span>pio</span></b></a>
    <span class="kicker">CONVITE DE EQUIPA</span><h1>Cria o teu acesso à equipa.</h1>
    <p>O convite já está associado ao email para o qual foi enviado. Define o teu nome no sistema e cria uma palavra-passe.</p>
    <p v-if="!token" class="form-error">Este convite não tem um token válido. Pede ao dono para enviar outro.</p>
    <form v-else class="stack-form invite-accept-form" @submit.prevent="accept"><label>Nome que aparecerá no sistema<input v-model.trim="name" required minlength="2" maxlength="120" autocomplete="name" /></label><label>Cria uma palavra-passe<input v-model="password" required type="password" minlength="10" maxlength="100" autocomplete="new-password" /></label><p v-if="error" class="form-error" role="alert">{{ error }}</p><button class="button primary full" :disabled="busy">{{ busy ? 'A criar acesso…' : 'Aceitar convite' }}</button></form>
  </section></main>
</template>
