<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { Leaf, ArrowRight, Eye, EyeOff } from '@lucide/vue'
import { api, ApiFailure } from '../services/api'
import { signInWithGoogle, signInWithPassword } from '../services/auth'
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
async function enter(login: () => Promise<User | null>) {
  error.value = ''
  notice.value = ''
  busy.value = true
  try {
    const user = await login()
    if (!user) return
    void feedback.success('Sessão iniciada', `Bem-vindo de volta, ${user.name.split(' ')[0]}.`)
    const destination = typeof route.query.next === 'string' ? route.query.next : user.role === 'ADMIN' || user.role === 'PLATFORM_STAFF' ? '/admin' : user.role === 'STAFF' ? '/app/orders' : '/app'
    await router.push(destination)
  } catch (err) {
    const message = err instanceof ApiFailure ? err.message : 'Não foi possível contactar o servidor.'
    if (err instanceof ApiFailure && err.payload.code === 'LINK_REQUIRED') notice.value = message
    else error.value = message
  }
  finally { busy.value = false }
}
const submit = () => enter(() => signInWithPassword(form.value.email, form.value.password))
const google = () => enter(signInWithGoogle)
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
          <button class="button outline full" type="button" :disabled="busy" @click="google">
            <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
            Continuar com Google
          </button>
        </form>
        <div class="auth-links">
          <br>
          <RouterLink to="/forgot-password">Esqueci-me da palavra-passe</RouterLink>
          <p class="auth-switch">Ainda não tens conta? <button type="button" @click="contactTeam">Solicitar conta</button></p>
        </div>
      </div>
      <div class="auth-copyright"><span>© 2026 <a href="https://ankofa.com" target="_blank" rel="noopener noreferrer">Ankofa</a></span><span>Uma mesa, muitas histórias.</span></div>
    </section>
  </main>
</template>
