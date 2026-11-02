<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { Leaf, ArrowRight, Eye, EyeOff } from '@lucide/vue'
import { api, ApiFailure, send } from '../services/api'
import { beginSession } from '../services/session'
import { feedback } from '../services/feedback'
import type { User } from '../types'

const router = useRouter()
const route = useRoute()
const reveal = ref(false)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const form = ref({ email: '', password: '' })
async function contactTeam() {
  try {
    const contacts = await api<{ whatsapp?: string | null; email?: string | null }>('/public/contact')
    await feedback.contactOptions({
      title: 'Solicitar criação de conta',
      text: 'A criação de contas é feita pela nossa equipa. Liga ou fala connosco no WhatsApp, ou envia um email para solicitar o teu acesso e o registo do restaurante.',
      phone: contacts.whatsapp,
      whatsapp: contacts.whatsapp,
      email: contacts.email,
      message: 'Olá! Gostaria de solicitar a criação de uma conta e do restaurante na plataforma Cardápio.',
    })
  } catch (cause) {
    void feedback.error('Contactos temporariamente indisponíveis', 'Não foi possível contactar a plataforma. Tenta novamente quando o serviço estiver disponível.')
  }
}
async function submit() {
  error.value = ''
  notice.value = ''
  busy.value = true
  try {
    const result = await send<{ user?: User; accessToken?: string }>('/auth/login', 'POST', { email: form.value.email, password: form.value.password })
    if (!result.user || !result.accessToken) throw new Error('Resposta de autenticação inválida.')
    beginSession(result.accessToken, result.user)
    void feedback.success('Sessão iniciada', `Bem-vindo de volta, ${result.user.name.split(' ')[0]}.`)
    const destination = typeof route.query.next === 'string' ? route.query.next : result.user.role === 'ADMIN' || result.user.role === 'PLATFORM_STAFF' ? '/admin' : result.user.role === 'STAFF' ? '/app/orders' : '/app'
    await router.push(destination)
  } catch (err) { error.value = err instanceof ApiFailure ? err.message : 'Não foi possível contactar o servidor.' }
  finally { busy.value = false }
}
</script>
<template>
  <main class="auth-page">
    <section class="auth-story">
      <div class="auth-brand"><span class="brand-mark">
          <Leaf :size="20" />
        </span><b>cardá<span>pio</span></b></div>
      <div class="story-copy"><span class="kicker">A HOSPITALIDADE COMEÇA AQUI</span>
        <h1>O sabor da casa,<br><em>à distância de um QR.</em></h1>
        <p>Cardápios digitais simples de gerir, bonitos de partilhar e sempre atualizados.</p>
        <div class="story-rule"><span></span><small>FEITO PARA MESAS COM HISTÓRIA</small></div>
      </div>
      <div class="story-foot"><span>01 / 03</span><span>PUBLICAR · PARTILHAR · SERVIR</span></div>
    </section>
    <section class="auth-form-side">
      <div class="auth-form-wrap">
        <div class="mobile-brand"><span class="brand-mark">
            <Leaf :size="20" />
          </span><b>cardá<span>pio</span></b></div><span class="kicker">BEM-VINDO DE VOLTA</span>
        <h2>Entra na tua conta</h2>
        <p class="muted">Continua a cuidar da tua mesa digital.</p>
        <form @submit.prevent="submit" class="stack-form">
          <label>Email<input v-model.trim="form.email" type="email" autocomplete="email"
              required placeholder="nome@restaurante.ao" /></label>
          <p v-if="notice" class="form-success" role="status">{{ notice }}</p>
          <label>Palavra-passe<span class="password-wrap"><input v-model="form.password"
                :type="reveal ? 'text' : 'password'" autocomplete="current-password"
                required minlength="1" maxlength="100" placeholder="••••••••" /><button
                type="button" class="reveal" :aria-label="reveal ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'"
                @click="reveal = !reveal">
                <EyeOff v-if="reveal" :size="17" />
                <Eye v-else :size="17" />
              </button></span></label>
          <p v-if="error" class="form-error" role="alert">{{ error }}</p>
          <button class="button primary full" type="submit" :disabled="busy">{{ busy ? 'A processar…' :
            'Entrar' }}
            <ArrowRight v-if="!busy" :size="17" />
          </button>
        </form>
        <div class="auth-links">
          <br><br>
          <RouterLink to="/forgot-password">Esqueci-me da palavra-passe</RouterLink>
          <p class="auth-switch">Ainda não tens conta? <button type="button" @click="contactTeam">Solicitar conta</button></p>
        </div>
      </div>
      <div class="auth-copyright"><span>© 2026 <a href="https://ankofa.com" target="_blank" rel="noopener noreferrer">Ankofa</a></span><span>Uma mesa, muitas histórias.</span></div>
    </section>
  </main>
</template>
