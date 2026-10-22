<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { Leaf, ArrowRight, Eye, EyeOff } from '@lucide/vue'
import { ApiFailure, send } from '../services/api'
import { beginSession } from '../services/session'
import { feedback } from '../services/feedback'
import type { User } from '../types'

const router = useRouter()
const route = useRoute()
const registering = ref(false)
const registrationPending = ref(false)
const reveal = ref(false)
const revealConfirm = ref(false)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const form = ref({ name: '', company_name: '', email: '', password: '', confirm: '' })
async function submit() {
  error.value = ''
  notice.value = ''
  if (registering.value && !registrationPending.value && form.value.password !== form.value.confirm) { error.value = 'As senhas não coincidem.'; void feedback.error('Confirma a palavra-passe', error.value); return }
  busy.value = true
  try {
    if (registering.value && !registrationPending.value) {
      const response = await send<{ message: string }>('/auth/register', 'POST', {
        name: form.value.name,
        company_name: form.value.company_name,
        email: form.value.email,
        password: form.value.password,
      })
      registrationPending.value = true
      void feedback.success('Confirma o teu email', response.message)
      return
    }

    if (registering.value && registrationPending.value) {
      const response = await send<{ message: string }>('/auth/register/resend', 'POST', { email: form.value.email })
      notice.value = response.message
      return
    }

    const result = await send<{ user?: User; accessToken?: string; verificationRequired?: boolean; message?: string }>('/auth/login', 'POST', { email: form.value.email, password: form.value.password })
    if (result.verificationRequired) {
      notice.value = result.message ?? 'O teu email ainda não foi confirmado. Enviámos um novo link de confirmação.'
      return
    }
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
          </span><b>cardá<span>pio</span></b></div><span class="kicker">{{ registering ? registrationPending ?
            'CONFIRMAÇÃO DE EMAIL' : 'COMEÇA POR AQUI' : 'BEM-VINDO DE VOLTA' }}</span>
        <h2>{{ registering ? registrationPending ? 'Confirma o teu email' : 'Cria a tua conta' : 'Entra na tua conta' }}
        </h2>
        <p class="muted">{{ registering ? registrationPending ? `Enviámos um link de confirmação para ${form.email}.` :
          'O teu primeiro menu começa com um nome.' : 'Continua a cuidar da tua mesa digital.' }}</p>
        <form @submit.prevent="submit" class="stack-form">
          <template v-if="registering && !registrationPending"><label>O teu nome<input v-model.trim="form.name"
                autocomplete="name" required minlength="2" maxlength="120"
                placeholder="Como te chamamos?" /></label><label>Nome da empresa ou restaurante<input
                v-model.trim="form.company_name" autocomplete="organization" required minlength="2" maxlength="160"
                placeholder="Nome que os clientes vão reconhecer" /></label></template>
          <label v-if="!registrationPending">Email<input v-model.trim="form.email" type="email" autocomplete="email"
              required placeholder="nome@restaurante.ao" /></label>
          <label v-else>Email<input :value="form.email" type="email" readonly aria-describedby="email-confirmation-hint" /></label>
          <small v-if="registrationPending" id="email-confirmation-hint">Abre a tua caixa de email e clica no link para confirmar a conta.</small>
            <p v-if="notice" class="form-success" role="status">{{ notice }}</p>
          <label v-if="!registrationPending">Palavra-passe<span class="password-wrap"><input v-model="form.password"
                :type="reveal ? 'text' : 'password'" :autocomplete="registering ? 'new-password' : 'current-password'"
                required :minlength="registering ? 10 : 1" maxlength="100" placeholder="••••••••••" /><button
                type="button" class="reveal" :aria-label="reveal ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'"
                @click="reveal = !reveal">
                <EyeOff v-if="reveal" :size="17" />
                <Eye v-else :size="17" />
              </button></span></label>
          <label v-if="registering && !registrationPending">Confirmar palavra-passe<span class="password-wrap"><input
                v-model="form.confirm" :type="revealConfirm ? 'text' : 'password'" autocomplete="new-password"
                minlength="10" required placeholder="Repete a palavra-passe" /><button type="button" class="reveal"
                :aria-label="revealConfirm ? 'Ocultar confirmação da palavra-passe' : 'Mostrar confirmação da palavra-passe'"
                @click="revealConfirm = !revealConfirm">
                <EyeOff v-if="revealConfirm" :size="17" />
                <Eye v-else :size="17" />
              </button></span></label>
          <p v-if="error" class="form-error" role="alert">{{ error }}</p>
          <button class="button primary full" type="submit" :disabled="busy">{{ busy ? 'A processar…' :
            registrationPending ?
              'Reenviar link de confirmação' : registering ? 'Enviar link de confirmação' : 'Entrar' }}
            <ArrowRight v-if="!busy" :size="17" />
          </button>
          <button v-if="registering && registrationPending" type="button" class="button quiet full" :disabled="busy"
            @click="registrationPending = false; error = ''; notice = ''">Voltar aos dados</button>
        </form>
        <div class="auth-links">
          <br><br>
          <RouterLink v-if="!registering" to="/forgot-password">Esqueci-me da palavra-passe</RouterLink>
          <p class="auth-switch">{{ registering ? 'Já tens conta?' : 'Ainda não tens conta?' }} <button
              @click="registering = !registering; registrationPending = false; error = ''; notice = ''">{{
                registering
                  ? 'Entrar' : 'Criar conta' }}</button></p>
        </div><small v-if="registering && !registrationPending" class="auth-note">A conta só é criada depois de
          confirmares o email. Recebes o plano Free.</small>
      </div>
      <div class="auth-copyright"><span>© 2026 <a href="https://ankofa.com" target="_blank" rel="noopener noreferrer">Ankofa</a></span><span>Uma mesa, muitas histórias.</span></div>
    </section>
  </main>
</template>
