<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ArrowRight, Leaf } from '@lucide/vue'
import { ApiFailure, send } from '../services/api'
import { beginSession } from '../services/session'
import type { User } from '../types'

const route = useRoute()
const router = useRouter()
const error = ref('')

async function confirmEmail() {
  const token = typeof route.query.token === 'string' ? route.query.token : ''
  if (!token) {
    error.value = 'Este link está incompleto. Entra com o teu email e palavra-passe para pedir outro.'
    return
  }

  await router.replace('/confirm-email')
  try {
    const result = await send<{ user: User; accessToken: string }>('/auth/register/verify', 'POST', { token })
    beginSession(result.accessToken, result.user)
    await router.replace(result.user.role === 'ADMIN' ? '/admin' : '/app')
  } catch (err) {
    error.value = err instanceof ApiFailure ? err.message : 'Não foi possível confirmar o email. Tenta novamente.'
  }
}

onMounted(() => { void confirmEmail() })
</script>

<template>
  <main class="confirm-email-page">
    <section class="confirm-email-panel">
      <div class="mobile-brand"><span class="brand-mark"><Leaf :size="20" /></span><b>cardá<span>pio</span></b></div>
      <span class="kicker">CONFIRMAÇÃO DE EMAIL</span>
      <h1>{{ error ? 'Não foi possível confirmar' : 'A confirmar o teu email' }}</h1>
      <p v-if="!error" class="muted" role="status">Estamos a validar o link. Vais entrar na tua conta em seguida.</p>
      <p v-else class="form-error" role="alert">{{ error }}</p>
      <RouterLink v-if="error" class="button primary full" to="/login">Ir para o login <ArrowRight :size="17" /></RouterLink>
    </section>
  </main>
</template>