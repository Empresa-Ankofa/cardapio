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
const reveal = ref(false)
const busy = ref(false)
const error = ref('')
const form = ref({ name: '', company_name: '', email: '', password: '', confirm: '' })
async function submit() {
  error.value = ''
  if (registering.value && form.value.password !== form.value.confirm) { error.value = 'As senhas não coincidem.'; return }
  busy.value = true
  try {
    const result = await send<{ user: User; accessToken: string }>(`/auth/${registering.value ? 'register' : 'login'}`, 'POST', {
      ...(registering.value ? { name: form.value.name, company_name: form.value.company_name } : {}), email: form.value.email, password: form.value.password,
    })
    beginSession(result.accessToken, result.user)
    void feedback.success(registering.value ? 'Conta criada' : 'Sessão iniciada', registering.value ? 'O teu plano Free já está ativo.' : `Bem-vindo de volta, ${result.user.name.split(' ')[0]}.`)
    const destination = typeof route.query.next === 'string' ? route.query.next : result.user.role === 'ADMIN' ? '/admin' : '/app'
    await router.push(destination)
  } catch (err) { error.value = err instanceof ApiFailure ? err.message : 'Não foi possível contactar o servidor.' }
  finally { busy.value = false }
}
</script>
<template>
  <main class="auth-page">
    <section class="auth-story"><div class="auth-brand"><span class="brand-mark"><Leaf :size="20" /></span><b>cardá<span>pio</span></b></div><div class="story-copy"><span class="kicker">A HOSPITALIDADE COMEÇA AQUI</span><h1>O sabor da casa,<br><em>à distância de um QR.</em></h1><p>Cardápios digitais simples de gerir, bonitos de partilhar e sempre atualizados.</p><div class="story-rule"><span></span><small>FEITO PARA MESAS COM HISTÓRIA</small></div></div><div class="story-foot"><span>01 / 03</span><span>PUBLICAR · PARTILHAR · SERVIR</span></div></section>
    <section class="auth-form-side"><div class="auth-form-wrap"><div class="mobile-brand"><span class="brand-mark"><Leaf :size="20" /></span><b>cardá<span>pio</span></b></div><span class="kicker">{{ registering ? 'COMEÇA POR AQUI' : 'BEM-VINDO DE VOLTA' }}</span><h2>{{ registering ? 'Cria a tua conta' : 'Entra na tua conta' }}</h2><p class="muted">{{ registering ? 'O teu primeiro menu começa com um nome.' : 'Continua a cuidar da tua mesa digital.' }}</p>
      <form @submit.prevent="submit" class="stack-form">
        <label v-if="registering">O teu nome<input v-model.trim="form.name" autocomplete="name" required minlength="2" maxlength="120" placeholder="Como te chamamos?" /></label>
        <label v-if="registering">Nome da empresa ou restaurante<input v-model.trim="form.company_name" autocomplete="organization" required minlength="2" maxlength="160" placeholder="Nome que os clientes vão reconhecer" /></label>
        <label>Email<input v-model.trim="form.email" type="email" autocomplete="email" required placeholder="nome@restaurante.ao" /></label>
        <label>Senha<span class="password-wrap"><input v-model="form.password" :type="reveal ? 'text' : 'password'" :autocomplete="registering ? 'new-password' : 'current-password'" required :minlength="registering ? 10 : 1" maxlength="100" placeholder="••••••••••" /><button type="button" class="reveal" :aria-label="reveal ? 'Ocultar senha' : 'Mostrar senha'" @click="reveal = !reveal"> <EyeOff v-if="reveal" :size="17" /><Eye v-else :size="17" /></button></span></label>
        <label v-if="registering">Confirmar senha<input v-model="form.confirm" type="password" autocomplete="new-password" required placeholder="Repete a senha" /></label>
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
        <button class="button primary full" type="submit" :disabled="busy">{{ busy ? 'A processar…' : registering ? 'Criar conta' : 'Entrar' }}<ArrowRight v-if="!busy" :size="17" /></button>
      </form><div class="auth-links"><RouterLink v-if="!registering" to="/forgot-password">Esqueci-me da palavra-passe</RouterLink><p class="auth-switch">{{ registering ? 'Já tens conta?' : 'Ainda não tens conta?' }} <button @click="registering = !registering; error = ''">{{ registering ? 'Entrar' : 'Criar conta' }}</button></p></div><small v-if="registering" class="auth-note">Ao criares conta, recebes o plano Free com até 3 menus.</small>
    </div><div class="auth-copyright">© 2026 Cardápio <span>Uma mesa, muitas histórias.</span></div></section>
  </main>
</template>
